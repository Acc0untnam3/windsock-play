import XCTest

/// Real fingers on the map: drags, pinches, double taps and taps for three minutes, near and far
final class Touch: XCTestCase {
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
