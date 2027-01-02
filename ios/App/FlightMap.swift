import MapKit
import UIKit

/// Apple's satellite map with Windsock's routes, airports, weather and rain on it
final class FlightMap: UIView, MKMapViewDelegate, CLLocationManagerDelegate {
    struct Scene: Decodable {
        struct Line: Decodable, Hashable { var a: [Double], b: [Double], kind: String }
        struct Pin: Decodable, Hashable { var at: [Double], t: String, n: String?, kind: String? }
        struct Sky: Decodable, Hashable { var at: [Double], k: Int, day: Int? }
        struct Plane: Decodable, Hashable { var at: [Double], rot: Double, r: String? }
        struct Gate: Decodable, Hashable {
            var at: [Double], g: String
            /// Airports and maps write the same gate as B36, 36 or B036
            func fits(_ n: String, _ c: CLLocationCoordinate2D) -> Bool {
                func plain(_ s: String) -> String { s.uppercased().filter { $0.isLetter || $0.isNumber }.replacingOccurrences(of: "(?<![0-9])0+(?=[0-9])", with: "", options: .regularExpression) }
                let a = plain(g); return !a.isEmpty && a == plain(n) && abs(c.latitude - at[1]) < 0.06 && abs(c.longitude - at[0]) < 0.1
            }
        }
        var lines: [Line], pins: [Pin], wx: [Sky], plane: Plane?, rain: String?, pad: [CGFloat], fit: [[Double]], key: String, follow: Double?, planes: Bool?, night: Bool?, places: Bool?, me: Bool?, gates: [Gate]?, reg: String?
    }
    private let map = MKMapView()
    private var now: Scene?, rain: MKTileOverlay?, night: Night?, placed = ""
    private let note = UILabel()
    private var around: Around!, marks: [Mark] = [], routes: [MKPolyline] = []
    weak var host: UIViewController?
    private var kinds: [ObjectIdentifier: String] = [:] // what each route line stands for
    var picked: ((String) -> Void)?

    override init(frame: CGRect) {
        super.init(frame: frame)
        map.frame = bounds; map.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        map.preferredConfiguration = look(false)
        map.delegate = self; map.isPitchEnabled = false; map.isRotateEnabled = false; map.showsCompass = false
        map.register(Dot.self, forAnnotationViewWithReuseIdentifier: "dot")
        map.register(JetView.self, forAnnotationViewWithReuseIdentifier: "jet"); map.register(GateView.self, forAnnotationViewWithReuseIdentifier: "gate")
        if #available(iOS 18, *) { map.selectableMapFeatures = [.pointsOfInterest] } // tap a lounge or a terminal for Apple's details
        // Start where it was last, rather than somewhere random
        if let l = UserDefaults.standard.array(forKey: "camera") as? [Double], l.count == 3 { map.setCamera(MKMapCamera(lookingAtCenter: CLLocationCoordinate2D(latitude: l[0], longitude: l[1]), fromDistance: l[2], pitch: 0, heading: 0), animated: false) }
        addSubview(map); around = Around(map); spotter.delegate = self
        note.font = .preferredFont(forTextStyle: .footnote); note.textColor = .white; note.textAlignment = .center; note.backgroundColor = UIColor(red: 6 / 255, green: 24 / 255, blue: 42 / 255, alpha: 0.8)
        note.layer.cornerRadius = 15; note.clipsToBounds = true; note.alpha = 0; note.isUserInteractionEnabled = false; addSubview(note)
        around.says = { [weak self] s in
            guard let self else { return }
            if let s { self.note.text = s; self.setNeedsLayout() }
            UIView.animate(withDuration: 0.25) { self.note.alpha = s == nil ? 0 : 1 }
        }
        let n = NotificationCenter.default
        n.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.around.awake = true } }
        n.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.around.awake = false } }
    }
    required init?(coder: NSCoder) { fatalError() }

    /// Names of shops, hotels and companies only when asked for. Airports and terminals always
    private func look(_ places: Bool) -> MKHybridMapConfiguration {
        let c = MKHybridMapConfiguration(elevationStyle: .realistic); c.pointOfInterestFilter = places ? .includingAll : MKPointOfInterestFilter(including: [.airport]); return c
    }
    // Where you are: the phone's own blue dot. It asks the first time you look closely at an airport, or when it is turned on
    private let spotter = CLLocationManager()
    private var seek = false
    private func meToo(ask: Bool = false) {
        let s = spotter.authorizationStatus, on = now?.me ?? false
        if on, ask, s == .notDetermined { spotter.requestWhenInUseAuthorization() }
        let ok = on && (s == .authorizedWhenInUse || s == .authorizedAlways)
        if map.showsUserLocation != ok { map.showsUserLocation = ok }
        if seek, ok, let l = map.userLocation.location { seek = false; map.setCamera(MKMapCamera(lookingAtCenter: l.coordinate, fromDistance: 6_000, pitch: 0, heading: 0), animated: true) }
    }
    func findMe() { seek = true; meToo(ask: true) }
    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) { DispatchQueue.main.async { self.meToo() } }
    private var told = Date.distantPast
    var moved: ((CLLocation) -> Void)?
    func mapView(_ m: MKMapView, didUpdate u: MKUserLocation) {
        if seek { meToo() }
        // Fast enough to be a plane leaving: the page may know which flight that is
        if let l = u.location, l.speed > 4, l.horizontalAccuracy < 200, -told.timeIntervalSinceNow > 15 { told = .now; moved?(l) }
    }

    func show(_ s: Scene) { TouchWindow.whenClear("scene") { [weak self] in self?.draw(s) } }
    private func draw(_ s: Scene) {
        let was = now; now = s
        if (s.places ?? false) != (was?.places ?? false) { map.preferredConfiguration = look(s.places ?? false) }
        if s.me != was?.me { meToo() }
        around.own = s.reg; around.mine = s.gates ?? []; around.on = s.planes ?? true
        if s.lines != was?.lines {
            map.removeOverlays(routes); routes = []; kinds = [:]
            for l in s.lines { var c = [pt(l.a), pt(l.b)]; let r = MKGeodesicPolyline(coordinates: &c, count: 2); kinds[ObjectIdentifier(r)] = l.kind; routes.append(r); map.addOverlay(r, level: .aboveRoads) }
        }
        if s.rain != was?.rain {
            if let rain { map.removeOverlay(rain) }
            rain = nil
            if let u = s.rain { let o = Rain(urlTemplate: u); o.tileSize = CGSize(width: 512, height: 512); o.minimumZ = 0; o.maximumZ = 10; rain = o; map.insertOverlay(o, at: 0, level: .aboveRoads) }
        }
        dusk()
        if s.pins != was?.pins || s.wx != was?.wx || s.plane != was?.plane {
            map.removeAnnotations(marks)
            marks = s.pins.map { Mark(pt($0.at), .pin($0)) } + s.wx.map { Mark(pt($0.at), .sky($0)) } + (s.plane.map { [Mark(pt($0.at), .plane($0))] } ?? [])
            map.addAnnotations(marks)
        }
        place(s)
    }

    /// Night moves about a quarter of a degree a minute, so a new one now and then is enough
    private func dusk() {
        let on = now?.night == true
        if let n = night, !on || n.made.timeIntervalSinceNow < -600 { map.removeOverlay(n); night = nil }
        if on, night == nil { let n = Night(); night = n; map.insertOverlay(n, at: 0, level: .aboveRoads) }
    }
    /// Frame the route between the title and the card, again only when what is shown changes
    private func place(_ s: Scene) {
        // Never ask for more edge than there is map
        var s = s; let most = max(0, bounds.height - 180), all = s.pad[0] + s.pad[1]
        if all > most { s.pad = s.pad.map { $0 * most / all } }
        let k = s.key + "\(s.pad)" + (s.follow == nil ? "" : "\(s.fit)")
        guard k != placed, bounds.height > 0, !s.fit.isEmpty else { return }
        let first = placed.isEmpty; placed = k
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in guard let c = self?.map.camera else { return }; UserDefaults.standard.set([c.centerCoordinate.latitude, c.centerCoordinate.longitude, c.centerCoordinateDistance], forKey: "camera") }
        map.layoutMargins = UIEdgeInsets(top: s.pad[0], left: 0, bottom: s.pad[1], right: 0)
        if s.follow != nil { return map.setCamera(MKMapCamera(lookingAtCenter: pt(s.fit[0]), fromDistance: 1_600_000, pitch: 0, heading: 0), animated: !first) }
        // Along the curve of the route, which bows away from a straight line
        var c = s.fit.map(pt); if c.count == 2 { let g = MKGeodesicPolyline(coordinates: &c, count: 2); c = (0..<g.pointCount).map { g.points()[$0].coordinate } }
        let m = middle(c), far = c.map { arc(m, $0) }.max() ?? 0
        if far > 2500 {
            // Too far for a flat frame: turn the globe to it
            map.setCamera(MKMapCamera(lookingAtCenter: CLLocationCoordinate2D(latitude: max(-45, min(50, m.latitude)), longitude: m.longitude), fromDistance: max(9_000_000, min(26_000_000, far * 4_200)), pitch: 0, heading: 0), animated: !first)
        } else {
            let r = c.reduce(MKMapRect.null) { $0.union(MKMapRect(origin: MKMapPoint($1), size: MKMapSize(width: 1, height: 1))) }
            let least = 60_000 * MKMapPointsPerMeterAtLatitude(m.latitude), q = r.insetBy(dx: min(0, (r.width - least) / 2), dy: min(0, (r.height - least) / 2))
            map.setVisibleMapRect(q, edgePadding: UIEdgeInsets(top: 48, left: 52, bottom: 32, right: 52), animated: !first)
        }
    }
    private func pt(_ p: [Double]) -> CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: p[1], longitude: p[0]) }
    private func arc(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D) -> Double { CLLocation(latitude: a.latitude, longitude: a.longitude).distance(from: CLLocation(latitude: b.latitude, longitude: b.longitude)) / 1000 }
    private func middle(_ l: [CLLocationCoordinate2D]) -> CLLocationCoordinate2D {
        var x = 0.0, y = 0.0, z = 0.0; let r = Double.pi / 180
        for c in l { x += cos(c.latitude * r) * cos(c.longitude * r); y += cos(c.latitude * r) * sin(c.longitude * r); z += sin(c.latitude * r) }
        return CLLocationCoordinate2D(latitude: atan2(z, hypot(x, y)) / r, longitude: atan2(y, x) / r)
    }
    #if DEBUG
    /// Flies about, near and far, to find anything that stops the app. Run with -roam
    func roam(_ n: Int = 0) {
        let at: [(Double, Double)] = [(51.47, -0.45), (41.67, 44.95), (38.78, -9.13), (40.64, -73.78), (-33.95, 151.18), (78.25, 15.5), (0, 179.9), (-77, 166), (25.25, 55.36), (35.55, 139.78)], far: [Double] = [40_000_000, 9_000_000, 1_500_000, 200_000, 30_000, 4_000, 900, 60_000, 3_000_000]
        var i = task_vm_info_data_t(), c = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        _ = withUnsafeMutablePointer(to: &i) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(c)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &c) } }
        print("roam:", n, "memory", i.phys_footprint / 1_048_576, "MB, overlays", map.overlays.count, "marks", map.annotations.count, "rain", rain != nil)
        if let j = map.annotations.compactMap({ $0 as? Jet }).first(where: { $0.route == nil && !$0.plane.down }), n % 3 == 0 { map.selectAnnotation(j, animated: false) }
        guard n < at.count * far.count else { return print("roam: done") }
        let p = at[n / far.count]
        map.setCamera(MKMapCamera(lookingAtCenter: CLLocationCoordinate2D(latitude: p.0, longitude: p.1), fromDistance: far[n % far.count], pitch: 0, heading: 0), animated: n % 2 == 0)
        if n % 7 == 3, var s = now { s.pad = [[60, 900], [60, 400], [0, 0], [500, 500]][n / 7 % 4]; s.key += "\(n)"; DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.show(s) } }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.2) { self.roam(n + 1) }
    }
    #endif
    override func layoutSubviews() { super.layoutSubviews();
        let w = note.intrinsicContentSize.width + 28; note.frame = CGRect(x: (bounds.width - w) / 2, y: safeAreaInsets.top + 62, width: w, height: 30)
        if let now { place(now) } }

    func mapView(_ m: MKMapView, rendererFor o: MKOverlay) -> MKOverlayRenderer {
        if let t = o as? MKTileOverlay { let r = MKTileOverlayRenderer(tileOverlay: t); r.alpha = t is Night ? 1 : 0.7; return r }
        guard let l = o as? MKPolyline else { return MKOverlayRenderer(overlay: o) }
        let r = MKPolylineRenderer(polyline: l), hot = UIColor(red: 1, green: 92 / 255, blue: 38 / 255, alpha: 1)
        r.lineCap = .round
        if routes.contains(l), map.visibleMapRect.width < 60_000 { r.alpha = 0.25 }
        switch kinds[ObjectIdentifier(l)] ?? l.title ?? "" {
        case "came": r.strokeColor = UIColor(red: 1, green: 225 / 255, blue: 130 / 255, alpha: 0.95); r.lineWidth = 3
        case "goes": r.strokeColor = UIColor(red: 1, green: 225 / 255, blue: 130 / 255, alpha: 0.75); r.lineWidth = 2.5; r.lineDashPattern = [2, 7]
        case "main": r.strokeColor = hot; r.lineWidth = 5
        case "air": r.strokeColor = .white; r.lineWidth = 3
        case "flown": r.strokeColor = hot; r.lineWidth = 5
        case "past": r.strokeColor = hot.withAlphaComponent(0.9); r.lineWidth = 2
        default: r.strokeColor = UIColor(red: 1, green: 195 / 255, blue: 166 / 255, alpha: 0.8); r.lineWidth = 2
        }
        return r
    }
    func mapView(_ m: MKMapView, viewFor a: MKAnnotation) -> MKAnnotationView? {
        if let j = a as? Jet { let v = m.dequeueReusableAnnotationView(withIdentifier: "jet", for: j) as? JetView; v?.draw(j); return v }
        if let g = a as? Spot { let v = m.dequeueReusableAnnotationView(withIdentifier: "gate", for: g) as? GateView; v?.draw(g); return v }
        guard let a = a as? Mark else { return nil }
        let v = m.dequeueReusableAnnotationView(withIdentifier: "dot", for: a) as? Dot; v?.draw(a.what); v?.isHidden = close && !a.mine; return v
    }
    func mapView(_ m: MKMapView, didDeselect a: MKAnnotation) { if let j = a as? Jet { around.drop(j) } }
    func mapView(_ m: MKMapView, regionDidChangeAnimated animated: Bool) { around.moved(); thin(); TouchWindow.whenClear("dusk") { [weak self] in self?.dusk() } }
    func mapViewDidChangeVisibleRegion(_ m: MKMapView) { around.moving() }
    /// Down among the gates, the routes fade so they don't cover them
    private var close: Bool { map.visibleMapRect.width < 60_000 }
    private func thin() {
        // The airport's own pin and the weather would only cover it from here
        for m in marks { map.view(for: m)?.isHidden = close && !m.mine }
        if close { meToo(ask: true) }
        let a: CGFloat = map.visibleMapRect.width < 60_000 ? 0.25 : 1
        for l in routes { if let r = map.renderer(for: l), r.alpha != a { r.alpha = a; r.setNeedsDisplay() } }
    }
    func mapView(_ m: MKMapView, didSelect a: MKAnnotation) {
        if let j = a as? Jet { return around.pick(j) } // it has a callout of its own
        if #available(iOS 18, *), let f = a as? MKMapFeatureAnnotation {
            Task { [weak self] in
                let i = try? await MKMapItemRequest(mapFeatureAnnotation: f).mapItem
                m.deselectAnnotation(f, animated: true)
                guard let i, let h = self?.host, h.presentedViewController == nil else { return }
                let d = MKMapItemDetailViewController(mapItem: i, displaysMap: false); d.delegate = self
                d.sheetPresentationController?.detents = [.medium(), .large()]; d.sheetPresentationController?.prefersGrabberVisible = true
                h.present(d, animated: true)
            }
            return
        }
        m.deselectAnnotation(a, animated: false)
        if let a = a as? Mark, case .pin(let p) = a.what, let n = p.n { picked?(n) }
    }
}

@available(iOS 18, *) extension FlightMap: MKMapItemDetailViewControllerDelegate {
    func mapItemDetailViewControllerDidFinish(_ d: MKMapItemDetailViewController) { d.dismiss(animated: true) }
}

/// The radar's pictures stop at zoom 7. Closer in, the right part of the nearest one is enlarged
final class Rain: MKTileOverlay {
    override func loadTile(at p: MKTileOverlayPath, result: @escaping (Data?, Error?) -> Void) {
        guard p.z > 7 else { return super.loadTile(at: p, result: result) }
        let d = p.z - 7, n = 1 << d
        super.loadTile(at: MKTileOverlayPath(x: p.x >> d, y: p.y >> d, z: 7, contentScaleFactor: p.contentScaleFactor)) { data, e in
            guard let data, let i = UIImage(data: data)?.cgImage else { return result(nil, e) }
            let s = CGFloat(i.width) / CGFloat(n), f = UIGraphicsImageRendererFormat(); f.scale = 1; f.opaque = false
            guard let c = i.cropping(to: CGRect(x: CGFloat(p.x & (n - 1)) * s, y: CGFloat(p.y & (n - 1)) * s, width: s, height: s)) else { return result(nil, nil) }
            result(UIGraphicsImageRenderer(size: CGSize(width: 256, height: 256), format: f).pngData { _ in UIImage(cgImage: c).draw(in: CGRect(x: 0, y: 0, width: 256, height: 256)) }, nil)
        }
    }
}

final class Mark: NSObject, MKAnnotation {
    enum What { case pin(FlightMap.Scene.Pin), sky(FlightMap.Scene.Sky), plane(FlightMap.Scene.Plane) }
    let coordinate: CLLocationCoordinate2D, what: What
    init(_ c: CLLocationCoordinate2D, _ w: What) { coordinate = c; what = w }
    var mine: Bool { if case .plane = what { return true }; return false }
    var title: String? { if case .pin(let p) = what { return p.t.isEmpty ? nil : p.t }; return nil }
}

final class Dot: MKAnnotationView {
    private let dot = UIView(), label = UILabel(), box = UIView(), icon = UIImageView()
    override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        canShowCallout = false; for v in [dot, box, icon] { addSubview(v) }
        box.addSubview(label); box.layer.cornerRadius = 7; box.backgroundColor = UIColor(red: 6 / 255, green: 24 / 255, blue: 42 / 255, alpha: 0.85)
        label.textColor = .white; icon.contentMode = .scaleAspectFit
    }
    required init?(coder: NSCoder) { fatalError() }
    func draw(_ w: Mark.What) {
        transform = .identity; icon.transform = .identity; backgroundColor = .clear; layer.cornerRadius = 0
        let hot = UIColor(red: 1, green: 92 / 255, blue: 38 / 255, alpha: 1)
        switch w {
        case .pin(let p):
            let spot = p.kind == "spot", pale = p.kind == "pale", z: CGFloat = pale ? 10 : 15
            frame.size = CGSize(width: 30, height: 30); icon.isHidden = true; dot.isHidden = false
            dot.frame = CGRect(x: 15 - z / 2, y: 15 - z / 2, width: z, height: z); dot.layer.cornerRadius = z / 2
            dot.backgroundColor = pale ? UIColor(red: 1, green: 195 / 255, blue: 166 / 255, alpha: 0.95) : .white; dot.layer.borderColor = hot.cgColor; dot.layer.borderWidth = pale ? 2 : 4
            box.isHidden = p.t.isEmpty
            label.text = p.t; label.font = UIFont(name: "Geist-Regular", size: 15).map { UIFont(descriptor: $0.fontDescriptor.addingAttributes([.traits: [UIFontDescriptor.TraitKey.weight: UIFont.Weight.semibold]]), size: spot ? 13 : 15) } ?? .systemFont(ofSize: 15, weight: .semibold)
            label.sizeToFit(); let s = label.bounds.size
            box.frame = CGRect(x: 15 - (s.width + 14) / 2, y: 3 - s.height - 8, width: s.width + 14, height: s.height + 5); label.frame.origin = CGPoint(x: 7, y: 2.5)
            displayPriority = spot ? .defaultLow : .required; collisionMode = .rectangle; zPriority = .init(pale ? 10 : 500)
            isAccessibilityElement = !p.t.isEmpty; accessibilityLabel = p.t
        case .sky(let s):
            frame.size = CGSize(width: 34, height: 34); dot.isHidden = true; box.isHidden = true; icon.isHidden = false
            backgroundColor = UIColor(red: 11 / 255, green: 34 / 255, blue: 56 / 255, alpha: 0.88); layer.cornerRadius = 17
            icon.frame = bounds.insetBy(dx: 6, dy: 6)
            icon.image = UIImage(systemName: symbol(.init(t: 0, k: s.k, day: s.day != 0)))?.applyingSymbolConfiguration(.preferringMulticolor())
            displayPriority = .required; zPriority = .init(300)
        case .plane(let p):
            frame.size = CGSize(width: 44, height: 44); dot.isHidden = true; box.isHidden = true; icon.isHidden = false
            icon.frame = bounds.insetBy(dx: 4, dy: 4); icon.image = UIImage(systemName: "airplane", withConfiguration: UIImage.SymbolConfiguration(pointSize: 30, weight: .bold))?.withTintColor(.white, renderingMode: .alwaysOriginal)
            icon.layer.shadowColor = UIColor.black.cgColor; icon.layer.shadowOpacity = 0.7; icon.layer.shadowRadius = 3; icon.layer.shadowOffset = .zero
            // The symbol points right, and headings count from north
            icon.transform = CGAffineTransform(rotationAngle: (p.rot - 90) * .pi / 180); displayPriority = .required; zPriority = .init(900)
        }
    }
}
