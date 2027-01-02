import MapKit
import SwiftUI
import UserNotifications
import WebKit
import WidgetKit

@main final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    /// The open screen, and a flight to show once there is one
    static weak var screen: Screen?
    static var tapped: String?
    private static var asked: [([String: Any]) -> Void] = []
    /// The address alerts go to. The phone's question only appears when `ask` is true
    static func address(ask: Bool, _ done: @escaping ([String: Any]) -> Void) {
        let c = UNUserNotificationCenter.current()
        c.getNotificationSettings { s in
            func go(_ ok: Bool) { DispatchQueue.main.async { if ok { asked.append(done); UIApplication.shared.registerForRemoteNotifications() } else { done(["denied": true]) } } }
            switch s.authorizationStatus {
            case .authorized, .provisional, .ephemeral: go(true)
            case .notDetermined where ask: c.requestAuthorization(options: [.alert, .sound]) { ok, _ in go(ok) }
            default: go(false)
            }
        }
    }
    private func answer(_ o: [String: Any]) { let l = Self.asked; Self.asked = []; l.forEach { $0(o) } }
    func application(_ a: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken d: Data) { answer(["token": d.map { String(format: "%02x", $0) }.joined()]) }
    func application(_ a: UIApplication, didFailToRegisterForRemoteNotificationsWithError e: Error) { answer(["error": e.localizedDescription]) }
    /// Each alert also brings the widgets up to date
    func application(_ a: UIApplication, didReceiveRemoteNotification i: [AnyHashable: Any], fetchCompletionHandler done: @escaping (UIBackgroundFetchResult) -> Void) { WidgetCenter.shared.reloadAllTimelines(); done(.newData) }
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) { done([.banner, .list, .sound]) }
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        if let k = r.notification.request.content.userInfo["k"] as? String { if let s = Self.screen { s.open(k) } else { Self.tapped = k } }
        done()
    }
    func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        Live.watch()
        #if DEBUG
        setvbuf(stdout, nil, _IOLBF, 0) // so notes reach the build log straight away
        if CommandLine.arguments.contains("-draw") { Draw.all() }
        #endif
        return true
    }
    func application(_ a: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: nil, sessionRole: s.role); c.delegateClass = SceneDelegate.self; return c
    }
}
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let screen = Screen()
    func scene(_ s: UIScene, willConnectTo session: UISceneSession, options o: UIScene.ConnectionOptions) {
        guard let s = s as? UIWindowScene else { return }
        let w = TouchWindow(windowScene: s); w.rootViewController = screen; window = w; w.makeKeyAndVisible()
        AppDelegate.screen = screen
        link(o.urlContexts)
        if let k = AppDelegate.tapped { AppDelegate.tapped = nil; screen.open(k) }
    }
    func scene(_ s: UIScene, openURLContexts l: Set<UIOpenURLContext>) { link(l) }
    func sceneDidBecomeActive(_ s: UIScene) { screen.back() }
    func sceneDidEnterBackground(_ s: UIScene) { TouchWindow.down = false; WidgetCenter.shared.reloadAllTimelines() }
    private func link(_ l: Set<UIOpenURLContext>) { if let u = l.first?.url, u.host() == "flight" { screen.open(u.lastPathComponent) } }
}

/// Knows when a finger is down, so nothing under it is taken away. It also stops gestures holding touches back:
/// with a map behind a web page, iOS could lose a held touch and stop the app.
final class TouchWindow: UIWindow {
    static var down = false
    private static var later: [String: () -> Void] = [:]
    /// Do this now, or as soon as the last finger lifts. Only the newest of each kind is kept
    static func whenClear(_ k: String, _ f: @escaping () -> Void) { if down { later[k] = f } else { f() } }
    private var eased = Date.distantPast
    override func sendEvent(_ e: UIEvent) {
        if e.type == .touches {
            if e.allTouches?.contains(where: { $0.phase == .began }) == true { ease() }
            Self.down = e.allTouches?.contains { $0.phase != .ended && $0.phase != .cancelled } == true
        }
        super.sendEvent(e)
        if !Self.down, !Self.later.isEmpty { DispatchQueue.main.async { guard !Self.down else { return }; let l = Self.later; Self.later = [:]; l.values.forEach { $0() } } }
    }
    private func ease() {
        guard Date.now.timeIntervalSince(eased) > 1 else { return }
        eased = .now; ease(self)
    }
    private func ease(_ v: UIView) {
        for g in v.gestureRecognizers ?? [] { if g.delaysTouchesBegan { g.delaysTouchesBegan = false }; if g.delaysTouchesEnded { g.delaysTouchesEnded = false } }
        if v is WKWebView || v is MKAnnotationView { return } // the page looks after its own
        v.subviews.forEach(ease)
    }
}

#if DEBUG
/// Saves a picture of every widget, so they can be checked without a phone. Run with -draw
@MainActor enum Draw {
    static func all() {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0], now = Date.now
        let sizes: [(String, WidgetFamily, CGSize)] = [("small", .systemSmall, .init(width: 170, height: 170)), ("medium", .systemMedium, .init(width: 364, height: 170)), ("large", .systemLarge, .init(width: 364, height: 382)), ("strip", .accessoryRectangular, .init(width: 172, height: 76)), ("ring", .accessoryCircular, .init(width: 76, height: 76)), ("large2", .systemLarge, .init(width: 338, height: 354)), ("medium2", .systemMedium, .init(width: 338, height: 158))]
        let then = Flight.sample(now, leavesIn: 100, far: true)
        let l: [(String, Flight?)] = [("before", .sample(now)), ("late", .sample(now, leavesIn: 2.1, late: 45)), ("far", .sample(now, leavesIn: 75, far: true)), ("go", .sample(now, leavesIn: 1.4)), ("air", .sample(now, leavesIn: -1.6)), ("landed", .sample(now, leavesIn: -3.5, landed: true)), ("cancelled", .sample(now, cancelled: true)), ("none", nil)]
        for (n, f) in l { for (s, fam, z) in sizes {
            let lock = s == "strip" || s == "ring"
            let v = Face(f: f, then: f == nil ? nil : then, now: now, family: fam).frame(width: z.width, height: z.height).background { if lock { Color(0x3A4654) } else { Paint(f, now).fill } }
                .clipShape(RoundedRectangle(cornerRadius: lock ? 14 : 24, style: .continuous)).environment(\.colorScheme, .dark)
            let r = ImageRenderer(content: v); r.scale = 3
            try? r.uiImage?.pngData()?.write(to: dir.appendingPathComponent("\(s)-\(n).png"))
        } }
        // The Lock Screen and the Dynamic Island
        for (n, f) in l { guard let f else { continue }
            let says: [String: (String, String)] = ["before": ("Leave for the airport by 17:50", ""), "late": ("Leaving 45m late, arriving 36m late", "bad"), "go": ("Be at gate B36 by 20:00", ""), "air": ("Sunset on the left", ""), "landed": ("Bags on belt 7", "good"), "cancelled": ("Ask the airline to move you to another flight", "bad")]
            guard let w = says[n] else { continue }
            var g = f; g.line = .init(t: w.0, mood: w.1)
            let t = Trip(g), c = Trip.ContentState(g, now), x = t.flight(c), say = c.saying(t, old: false)
            func keep(_ v: some View, _ s: String) { let r = ImageRenderer(content: v.environment(\.colorScheme, .dark)); r.scale = 3; try? r.uiImage?.pngData()?.write(to: dir.appendingPathComponent("\(s)-\(n).png")) }
            let card = LiveCard(f: x, line: say, now: now).frame(width: 364).fixedSize(horizontal: false, vertical: true)
            let h = UIHostingController(rootView: card).sizeThatFits(in: CGSize(width: 364, height: 2000)).height
            print("size: live-\(n) needs \(Int(h.rounded(.up))) of 160\(h > 160 ? " TOO TALL" : "")")
            keep(card.clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous)), "live")
            keep(VStack(spacing: 14) {
                HStack { IslandLeft(f: x, now: now); Spacer(); IslandRight(f: x, now: now) }.padding(.horizontal, 10).frame(width: 240, height: 37).background(Capsule().fill(.black))
                VStack(spacing: 6) { HStack(alignment: .top) { IslandEnd(f: x, out: true, now: now); Spacer(); IslandMiddle(f: x, now: now); Spacer(); IslandEnd(f: x, out: false, now: now) }; IslandFoot(f: x, line: say, now: now) }.padding(16).frame(width: 371).background(RoundedRectangle(cornerRadius: 42).fill(.black))
                IslandDot(f: x, now: now).frame(width: 30, height: 30).padding(4).background(Circle().fill(.black))
            }.padding(8).background(Color(0x3A4654)), "island")
        }
        // How tall each needs to be, against the room it has
        for (n, f) in l { guard let f else { continue }
            for (s, fam, z) in sizes.prefix(3) {
                let h = UIHostingController(rootView: Face(f: f, then: then, now: now, family: fam).full(f).frame(width: z.width).fixedSize(horizontal: false, vertical: true)).sizeThatFits(in: CGSize(width: z.width, height: 2000)).height
                print("size: \(s)-\(n) needs \(Int(h.rounded(.up))) of \(Int(z.height))\(h > z.height ? " TOO TALL" : "")")
            }
        }
        try? Data("done".utf8).write(to: dir.appendingPathComponent("done.txt"))
    }
}
#endif
