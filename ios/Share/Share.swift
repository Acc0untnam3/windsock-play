import UIKit
import UniformTypeIdentifiers
import UserNotifications

/// Airsock in the share sheet. It reads what was shared, leaves it for the app and says so.
/// iOS doesn't let it open the app itself, so a notification does that with one tap.
final class ShareScreen: UIViewController {
    private let title1 = UILabel(), words = UILabel(), wheel = UIActivityIndicatorView(style: .medium), ok = UIButton(configuration: .filled())

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 11 / 255, green: 33 / 255, blue: 54 / 255, alpha: 1)
        overrideUserInterfaceStyle = .dark
        title1.font = .preferredFont(forTextStyle: .title2, compatibleWith: UITraitCollection(legibilityWeight: .bold)); title1.textColor = .white; title1.text = "Reading…"
        words.font = .preferredFont(forTextStyle: .body); words.textColor = UIColor(white: 1, alpha: 0.85); words.numberOfLines = 0; words.text = "This happens on your phone. Nothing is sent anywhere."
        for l in [title1, words] { l.adjustsFontForContentSizeCategory = true }
        ok.configuration?.title = "Done"; ok.configuration?.cornerStyle = .large; ok.configuration?.buttonSize = .large; ok.configuration?.baseBackgroundColor = UIColor(red: 1, green: 92 / 255, blue: 38 / 255, alpha: 1); ok.configuration?.baseForegroundColor = UIColor(red: 11 / 255, green: 28 / 255, blue: 44 / 255, alpha: 1)
        ok.addAction(UIAction { [weak self] _ in self?.extensionContext?.completeRequest(returningItems: nil) }, for: .touchUpInside); ok.isHidden = true
        wheel.color = .white; wheel.startAnimating()
        let s = UIStackView(arrangedSubviews: [title1, words, wheel, ok]); s.axis = .vertical; s.spacing = 14; s.setCustomSpacing(24, after: words)
        s.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(s)
        NSLayoutConstraint.activate([s.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24), s.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24), s.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 32)])
        if let p = sheetPresentationController { p.detents = [.medium()]; p.prefersGrabberVisible = true }
        Task { await read() }
    }

    private func read() async {
        var all = Reader.Found()
        for i in (extensionContext?.inputItems as? [NSExtensionItem]) ?? [] {
            for p in i.attachments ?? [] { let f = await one(p); all.text += f.text + "\n"; all.codes += f.codes }
            if all.isEmpty, let t = i.attributedContentText?.string { all.text = t }
        }
        wheel.stopAnimating(); ok.isHidden = false
        guard !all.isEmpty, Inbox.add(all) else {
            title1.text = "Nothing to read"; words.text = "Try a clearer picture, a PDF of the booking, or the booking text itself."; return
        }
        let told = await tell()
        title1.text = "Ready in Airsock"; words.text = told ? "Tap the notification, or open Airsock, to check your flights and add them." : "Open Airsock to check your flights and add them."
        UIAccessibility.post(notification: .screenChanged, argument: title1)
    }
    private func one(_ p: NSItemProvider) async -> Reader.Found {
        func data(_ t: UTType) async -> Data? { await withCheckedContinuation { c in _ = p.loadDataRepresentation(forTypeIdentifier: t.identifier) { d, _ in c.resume(returning: d) } } }
        func off(_ f: @escaping () -> Reader.Found) async -> Reader.Found { await Task.detached { autoreleasepool { f() } }.value }
        if p.hasItemConformingToTypeIdentifier(UTType.pdf.identifier), let d = await data(.pdf) { return await off { Reader.pdf(d) } }
        if p.hasItemConformingToTypeIdentifier(UTType.image.identifier), let d = await data(.image) { return await off { Reader.picture(d) } }
        for t in [UTType.html, .rtf] where p.hasItemConformingToTypeIdentifier(t.identifier) {
            if let d = await data(t), let s = try? NSAttributedString(data: d, options: [.documentType: t == .html ? NSAttributedString.DocumentType.html : .rtf, .characterEncoding: String.Encoding.utf8.rawValue], documentAttributes: nil) { return .init(text: s.string) }
        }
        if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            let s: String? = await withCheckedContinuation { c in _ = p.loadObject(ofClass: NSString.self) { s, _ in c.resume(returning: s as? String) } }
            if let s { return .init(text: s) }
            if let d = await data(.plainText) { return .init(text: String(decoding: d, as: UTF8.self)) }
        }
        return .init()
    }
    private func tell() async -> Bool {
        let c = UNUserNotificationCenter.current(), s = await c.notificationSettings()
        guard s.authorizationStatus == .authorized else { return false }
        let n = UNMutableNotificationContent(); n.title = "Add your flights"; n.body = "Airsock has read what you shared. Tap to check and add."
        return (try? await c.add(UNNotificationRequest(identifier: "shared", content: n, trigger: nil))) != nil
    }
}
