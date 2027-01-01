import SwiftUI
import WidgetKit

@main struct WindsockApp: App {
    @Environment(\.scenePhase) var phase
    let screen = Screen()
    init() {
        #if DEBUG
        setvbuf(stdout, nil, _IOLBF, 0) // so notes reach the build log straight away
        if CommandLine.arguments.contains("-draw") { Draw.all() }
        #endif
    }
    var body: some Scene {
        WindowGroup {
            Holder(screen: screen).ignoresSafeArea().background(Color(0x06182A)).preferredColorScheme(nil)
                .onOpenURL { u in if u.host() == "flight" { screen.open(u.lastPathComponent) } }
        }
        .onChange(of: phase) { _, p in if p == .active { screen.back() } else if p == .background { WidgetCenter.shared.reloadAllTimelines() } }
    }
}
struct Holder: UIViewControllerRepresentable {
    let screen: Screen
    func makeUIViewController(context: Context) -> Screen { screen }
    func updateUIViewController(_ c: Screen, context: Context) {}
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
