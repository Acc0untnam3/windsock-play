import XCTest

/// Real fingers on the map: drags, pinches, double taps and taps for three minutes, near and far
final class Touch: XCTestCase {
    /// The same flick with different styles, to find what a real phone needs. Only run by hand
    func testTry() throws {
        guard let all = ProcessInfo.processInfo.environment["TRY"] else { throw XCTSkip("only by hand") }
        for one in all.components(separatedBy: "|") {
            let app = XCUIApplication()
            app.launchArguments = ["-flights", ProcessInfo.processInfo.environment["FLIGHTS"] ?? "", "-open", "a1", "-css", Data(one.utf8).base64EncodedString()]
            app.launch()
            let grab = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Full card'")).firstMatch
            guard grab.waitForExistence(timeout: 90) else { print("try: no handle", one); continue }
            sleep(6)
            func at(_ y: Double) -> XCUICoordinate { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: y)) }
            func say(_ s: String) { sleep(2); print("try:", s, Int(grab.frame.midY), grab.label) }
            print("try: ----", one); say("rest")
            at(0.8).press(forDuration: 0.02, thenDragTo: at(0.6), withVelocity: 1400, thenHoldForDuration: 0); say("fast up")
            at(0.8).press(forDuration: 0.05, thenDragTo: at(0.5), withVelocity: 500, thenHoldForDuration: 0.1); say("slow up")
            at(0.3).press(forDuration: 0.02, thenDragTo: at(0.75), withVelocity: 1400, thenHoldForDuration: 0); say("down")
        }
    }
    /// The card: up with a flick, on through what is in it, and back down
    func testCard() {
        let app = XCUIApplication()
        app.launchArguments = ["-flights", ProcessInfo.processInfo.environment["FLIGHTS"] ?? "", "-open", "a1"]
        app.launch()
        let grab = app.buttons["Full card"].firstMatch
        XCTAssertTrue(grab.waitForExistence(timeout: 90)); sleep(8)
        func at(_ y: Double) -> XCUICoordinate { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: y)) }
        func y() -> Int { sleep(2); return Int(grab.frame.midY) }
        at(0.3).press(forDuration: 0.02, thenDragTo: at(0.36)); sleep(3) // the first touch after a cold start can be slow
        let low = y()
        at(0.8).press(forDuration: 0.02, thenDragTo: at(0.62), withVelocity: 1400, thenHoldForDuration: 0); let up = y()
        at(0.8).press(forDuration: 0.02, thenDragTo: at(0.5), withVelocity: 900, thenHoldForDuration: 0.1); let on = y()
        for _ in 0..<2 { at(0.3).press(forDuration: 0.02, thenDragTo: at(0.85), withVelocity: 1500, thenHoldForDuration: 0) }; let down = y()
        grab.tap(); let tap = y()
        at(0.3).press(forDuration: 0.02, thenDragTo: at(0.5), withVelocity: 1400, thenHoldForDuration: 0); let back = y()
        // A drag on the map must not move it
        at(0.25).press(forDuration: 0.02, thenDragTo: at(0.4)); let still = y()
        print("card: rests at", low, "flick up", up, "scroll on", on, "down", down, "tap", tap, "flick down", back, "map dragged", still)
        let a = XCTAttachment(screenshot: app.screenshot()); a.lifetime = .keepAlways; add(a)
        XCTAssertLessThan(up, low - 150); XCTAssertLessThan(tap, low - 150); XCTAssertEqual(back, low, accuracy: 6); XCTAssertEqual(still, back, accuracy: 6)
    }
    func testMap() {
        let app = XCUIApplication()
        app.launchArguments = ["-flights", ProcessInfo.processInfo.environment["FLIGHTS"] ?? ""]
        app.launch()
        let map = app.maps.firstMatch
        XCTAssertTrue(map.waitForExistence(timeout: 90)); sleep(12)
        func at(_ x: Double, _ y: Double) -> XCUICoordinate { app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)) }
        let end = Date.now + 180; var n = 0
        while Date.now < end {
            switch n % 8 {
            case 0: map.pinch(withScale: 3, velocity: 4)
            case 1: at(0.8, 0.3).press(forDuration: 0.03, thenDragTo: at(0.2, 0.42))
            case 2: at(0.5, 0.35).doubleTap()
            case 3: at(0.3, 0.45).press(forDuration: 0.03, thenDragTo: at(0.7, 0.2))
            case 4: map.pinch(withScale: 2.5, velocity: 3)
            case 5: at(0.5, 0.4).press(forDuration: 0.02, thenDragTo: at(0.5, 0.95)) // off the map, on to the page
            case 6: at(0.45, 0.33).tap()
            default: map.pinch(withScale: n % 24 < 8 ? 0.05 : 0.6, velocity: -3)
            }
            n += 1
            XCTAssertEqual(app.state, .runningForeground, "stopped after \(n) touches")
            if app.state != .runningForeground { return }
        }
        let a = XCTAttachment(screenshot: app.screenshot()); a.lifetime = .keepAlways; add(a)
        print("touch: done,", n, "touches")
    }
}
