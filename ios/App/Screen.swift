import MapKit
import UIKit
import WebKit
import WidgetKit

/// Apple Maps at the back, Windsock's page in front of it. Touches on the open part of the map go to the map.
final class Screen: UIViewController, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    private let map = FlightMap(), page = Glass(), files = Files()
    private var web: WKWebView { page.web }
    private var waiting: String?, ready = false
    private let born = Date.now
    /// Hides the map and page until the first flight is drawn, so opening is one calm step
    private let cover = UIView(), sock = UIImageView(image: UIImage(named: "Sock"))
    private func uncover() {
        guard cover.superview != nil, cover.alpha == 1 else { return }
        UIView.animate(withDuration: 0.28, delay: 0.05, options: [.curveEaseOut, .allowUserInteraction]) { self.cover.alpha = 0 } completion: { _ in self.cover.removeFromSuperview() }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 6 / 255, green: 24 / 255, blue: 42 / 255, alpha: 1)
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(files, forURLScheme: "windsock")
        c.userContentController.add(Weak(self), name: "windsock")
        c.allowsInlineMediaPlayback = true
        page.make(c)
        web.uiDelegate = self; web.navigationDelegate = self
        for v in [map, page] { v.frame = view.bounds; v.autoresizingMask = [.flexibleWidth, .flexibleHeight]; view.addSubview(v) }
        cover.frame = view.bounds; cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]; cover.backgroundColor = view.backgroundColor; cover.isUserInteractionEnabled = false; view.addSubview(cover)
        sock.sizeToFit(); sock.center = CGPoint(x: cover.bounds.midX, y: cover.bounds.midY); sock.autoresizingMask = [.flexibleTopMargin, .flexibleBottomMargin, .flexibleLeftMargin, .flexibleRightMargin]; cover.addSubview(sock)
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in self?.uncover() } // whatever happens
        map.host = self
        map.moved = { [weak self] l in if self?.ready == true { self?.web.evaluateJavaScript("windsock.here({lat:\(l.coordinate.latitude),lon:\(l.coordinate.longitude),speed:\(l.speed)})") } }
        map.picked = { [weak self] n in self?.call("spot", n) }
        #if DEBUG
        if let i = CommandLine.arguments.firstIndex(of: "-flights"), CommandLine.arguments.count > i + 1 {
            c.userContentController.addUserScript(WKUserScript(source: "if(!localStorage['windsock.flights'])localStorage['windsock.flights']=atob('\(CommandLine.arguments[i + 1])')", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        #endif
        #if DEBUG
        if let i = CommandLine.arguments.firstIndex(of: "-css"), CommandLine.arguments.count > i + 1 {
            c.userContentController.addUserScript(WKUserScript(source: "{const s=document.createElement('style');s.textContent=atob('\(CommandLine.arguments[i + 1])');document.head.append(s);const d=document.querySelector('#sheet');window.ev=[];for(const k of['touchstart','touchmove','touchend','touchcancel','scroll'])d.addEventListener(k,()=>{ev.push(k);document.querySelector('#grab').setAttribute('aria-label','Full card '+Object.entries(ev.reduce((a,x)=>(a[x]=(a[x]||0)+1,a),{})).join(' ')+' top '+Math.round(d.scrollTop)+' of '+d.scrollHeight+' in '+d.clientHeight)},{passive:true})}", injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        #endif
        if let i = CommandLine.arguments.firstIndex(of: "-open"), CommandLine.arguments.count > i + 1 { waiting = CommandLine.arguments[i + 1] }
        web.load(URLRequest(url: URL(string: "windsock://app/index.html")!))
        #if DEBUG
        print("page: asked for")
        #endif
    }
    #if DEBUG
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { print("page:", Int(Date.now.timeIntervalSince(born)), "loaded") }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { print("page: failed", e) }
    #endif

    func open(_ id: String) { if ready { call("open", id) } else { waiting = id } }
    /// Tell the page whether a widget is in use, so the server keeps its flights fresh
    func back() {
        if ready {
            web.evaluateJavaScript("windsock.live(\(Live.allowed))")
            if let f = Inbox.take() { shared(f) }
        }
        WidgetCenter.shared.getCurrentConfigurations { r in
            let on = ((try? r.get()) ?? []).isEmpty == false
            DispatchQueue.main.async { if self.ready { self.web.evaluateJavaScript("windsock.widget(\(on))") } }
        }
    }
    /// Words and codes from a booking or a picture, for the page to find the flights in
    private func shared(_ f: Reader.Found) {
        guard let d = try? JSONEncoder().encode(f), let s = String(data: d, encoding: .utf8) else { return }
        web.evaluateJavaScript("windsock.shared(\(s))")
    }
    private func call(_ f: String, _ v: String) {
        guard let d = try? JSONEncoder().encode([v]), let s = String(data: d, encoding: .utf8) else { return }
        web.evaluateJavaScript("windsock.\(f)(...\(s))") { _, e in
            #if DEBUG
            print("page: call", f, e.map { "\($0)" } ?? "ok")
            #endif
        }
    }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.protocol == "windsock", let b = m.body as? [String: String], let k = b["k"], let d = b["t"]?.data(using: .utf8) else { return }
        #if DEBUG
        print("page:", Int(Date.now.timeIntervalSince(born)), k, k == "map" ? String(b["t"]!.prefix(300)) : k == "solid" ? b["t"]! : "", "front:", UIApplication.shared.applicationState == .active)
        #endif
        switch k {
        case "ready": ready = true; back()
            #if DEBUG
            if CommandLine.arguments.contains("-roam") { DispatchQueue.main.asyncAfter(deadline: .now() + 6) { self.map.roam() } }
            #endif
            if let w = waiting { waiting = nil; DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.call("open", w) } }
        case "alerts":
            let ask = ((try? JSONSerialization.jsonObject(with: d)) as? [String: Any])?["ask"] as? Bool ?? false
            AppDelegate.address(ask: ask) { [weak self] o in
                #if DEBUG
                print("page: alerts", o.keys.joined())
                #endif
                guard let j = try? JSONSerialization.data(withJSONObject: o), let s = String(data: j, encoding: .utf8) else { return }
                self?.web.evaluateJavaScript("windsock.pushed(\(s))")
            }
        case "solid": if let s = try? JSONDecoder().decode(Glass.Solid.self, from: d) { page.solid = s }
        case "map": if let s = try? JSONDecoder().decode(FlightMap.Scene.self, from: d) { map.show(s) }
        case "flights": if let s = try? JSONDecoder().decode(Book.self, from: d) { s.save(); WidgetCenter.shared.reloadAllTimelines(); Live.sync(s) }
        case "shown": uncover()
        case "me": map.findMe()
        case "read":
            guard let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any], let im = (o["im"] as? String).flatMap({ Data(base64Encoded: $0) }) else { return shared(.init()) }
            Task { let f = await Task.detached { Reader.picture(im) }.value; self.shared(f) }
        default: break
        }
    }

    // Links to other sites open in the browser, and the page's questions appear as the phone's own
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url, u.scheme == "https" { UIApplication.shared.open(u) }
        return nil
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let u = a.request.url else { return .cancel }
        if u.scheme == "windsock" { return .allow }
        if ["https", "mailto", "tel", "maps"].contains(u.scheme ?? "") { await UIApplication.shared.open(u) }
        return .cancel
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { ready = false; w.load(URLRequest(url: URL(string: "windsock://app/index.html")!)) }
}

private final class Weak: NSObject, WKScriptMessageHandler {
    weak var to: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { to = t }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { to?.userContentController(c, didReceive: m) }
}

/// The page, see-through where the map shows
final class Glass: UIView {
    struct Solid: Decodable { var all: Bool, top: CGFloat, bottom: CGFloat }
    var solid = Solid(all: true, top: 0, bottom: 0)
    private(set) var web: WKWebView!
    func make(_ c: WKWebViewConfiguration) {
        web = WKWebView(frame: bounds, configuration: c)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false; web.backgroundColor = .clear; web.scrollView.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never; web.scrollView.bounces = false
        web.allowsLinkPreview = false
        #if DEBUG
        web.isInspectable = true
        #endif
        addSubview(web)
    }
    override func point(inside p: CGPoint, with e: UIEvent?) -> Bool { solid.all || p.y < solid.top || p.y >= solid.bottom }
}

/// Serves the page's files from inside the app
final class Files: NSObject, WKURLSchemeHandler {
    private let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json", "csv": "text/csv", "svg": "image/svg+xml", "png": "image/png", "woff2": "font/woff2", "wasm": "application/wasm", "txt": "text/plain"]
    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        guard let u = t.request.url, let root = Bundle.main.url(forResource: "Web", withExtension: nil) else { return t.didFailWithError(URLError(.badURL)) }
        let name = u.lastPathComponent, f = root.appendingPathComponent(name)
        guard u.host() == "app", u.pathComponents.count == 2, let d = try? Data(contentsOf: f) else {
            t.didReceive(HTTPURLResponse(url: u, statusCode: 404, httpVersion: nil, headerFields: nil)!); t.didFinish(); return
        }
        t.didReceive(HTTPURLResponse(url: u, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": types[f.pathExtension] ?? "application/octet-stream", "Content-Length": "\(d.count)", "Cache-Control": "no-store"])!)
        t.didReceive(d); t.didFinish()
    }
    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {}
}
