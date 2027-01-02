import ActivityKit
import UIKit

/// Puts the flight on the Lock Screen, keeps it right while the app is open, and tells the server where to send news after that
@MainActor enum Live {
    static var allowed: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }
    private static var seen: Set<String> = [], going = false, sent: [String: String] = [:]
    private static let life = 7.8 * 3600 // iOS ends them after eight hours

    /// From the moment the app starts, also when the server wakes it
    static func watch() {
        guard !going else { return }
        going = true
        if #available(iOS 17.2, *) { Task { for await t in Activity<Trip>.pushToStartTokenUpdates { tell("start", ["start": hex(t)]) } } }
        Task { for await a in Activity<Trip>.activityUpdates { follow(a) } }
        Activity<Trip>.activities.forEach(follow)
        Task { for await ok in ActivityAuthorizationInfo().activityEnablementUpdates { AppDelegate.screen?.back(); if !ok { tell("start", ["off": true]) } } }
    }
    private static func follow(_ a: Activity<Trip>) {
        guard seen.insert(a.id).inserted else { return }
        let k = a.attributes.k; note(k)
        // One for each flight: a new one takes over from an old one
        for b in Activity<Trip>.activities where b.attributes.k == k && b.id != a.id && seen.contains(b.id) { Task { await b.end(nil, dismissalPolicy: .immediate) } }
        if let t = a.pushToken { tell(k, ["k": k, "token": hex(t)]) }
        Task { for await t in a.pushTokenUpdates { tell(k, ["k": k, "token": hex(t)]) } }
        Task { for await s in a.activityStateUpdates where s == .dismissed || s == .ended {
            if !Activity<Trip>.activities.contains(where: { $0.attributes.k == k && $0.id != a.id && ($0.activityState == .active || $0.activityState == .stale) }) { tell(k, ["k": k, "ended": true]) }
            return
        } }
    }
    private static func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }

    /// Flights that have had one, so a flight swiped away stays away
    private static func note(_ k: String) { var l = had(); l[k] = l[k] ?? Date.now.timeIntervalSince1970; UserDefaults.standard.set(l, forKey: "live") }
    private static func had() -> [String: Double] { ((UserDefaults.standard.dictionary(forKey: "live") as? [String: Double]) ?? [:]).filter { Date.now.timeIntervalSince1970 - $0.value < 4 * 86400 } }

    /// About three hours before departure, or half an hour before it is time to leave home. The server uses the same rule
    static func begins(_ f: Flight) -> Date {
        let usual = f.leaves.addingTimeInterval(-3 * 3600), home = f.leave?.date.addingTimeInterval(-1800) ?? .distantFuture
        return max(f.leaves.addingTimeInterval(-5 * 3600), min(usual, home))
    }
    static func sync(_ b: Book) {
        guard allowed else { return }
        let now = Date.now
        for a in Activity<Trip>.activities where a.activityState == .active || a.activityState == .stale {
            guard let f = b.flights.first(where: { $0.k == a.attributes.k }), !f.over(now) else { Task { await a.end(nil, dismissalPolicy: .immediate) }; continue }
            let s = Trip.ContentState(f, now)
            if s != a.content.state, (s.c ?? 0) >= (a.content.state.c ?? 0) { Task { await a.update(.init(state: s, staleDate: now.addingTimeInterval(75 * 60))) } }
        }
        guard UIApplication.shared.applicationState == .active else { return }
        let old = had()
        for f in b.flights where old[f.k] == nil && !f.over(now) && now >= begins(f) {
            let p = f.phase(now)
            if p == .landed || p == .cancelled || (p == .air && f.lands.timeIntervalSince(now) > life) { continue }
            do { follow(try Activity.request(attributes: Trip(f), content: .init(state: .init(f, now), staleDate: now.addingTimeInterval(75 * 60)), pushType: .token)) } catch {
                #if DEBUG
                print("live:", error)
                #endif
            }
        }
        for (k, t) in sent where t.hasPrefix("!") { _ = k; post(String(t.dropFirst())) { sent[k] = $0 ? String(t.dropFirst()) : t } } // what couldn't be sent before
    }

    /// Only what changed is sent. A "!" in front marks what still has to go
    private static func tell(_ key: String, _ o: [String: Any]) {
        guard let d = try? JSONSerialization.data(withJSONObject: o, options: .sortedKeys), let s = String(data: d, encoding: .utf8), sent[key] != s else { return }
        sent[key] = "!" + s
        post(s) { ok in if ok, sent[key] == "!" + s { sent[key] = s } }
    }
    private static func post(_ s: String, _ done: @escaping @MainActor (Bool) -> Void) {
        guard let device = Book.read().device, let u = URL(string: "https://windsock-play.tombayles91.workers.dev/live") else { return done(false) }
        var q = URLRequest(url: u, timeoutInterval: 20); q.httpMethod = "POST"; q.httpBody = Data(s.utf8)
        q.setValue(device, forHTTPHeaderField: "x-windsock-device"); q.setValue("application/json", forHTTPHeaderField: "content-type")
        let b = UIApplication.shared.beginBackgroundTask()
        Task {
            let r = try? await URLSession.shared.data(for: q).1 as? HTTPURLResponse
            done(r?.statusCode == 200); UIApplication.shared.endBackgroundTask(b)
        }
    }
}
