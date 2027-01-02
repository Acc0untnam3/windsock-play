import ActivityKit
import SwiftUI
import WidgetKit

struct Moment: TimelineEntry {
    let date: Date
    let f: Flight?
    let then: Flight?
}

struct Source: TimelineProvider {
    func placeholder(in c: Context) -> Moment { Moment(date: .now, f: .sample(.now), then: nil) }
    func getSnapshot(in c: Context, completion: @escaping (Moment) -> Void) {
        let b = Book.read(), now = Date.now, f = b.current(now)
        completion(f == nil && c.isPreview ? placeholder(in: c) : Moment(date: now, f: f, then: b.after(f, now)))
    }
    func getTimeline(in c: Context, completion: @escaping (Timeline<Moment>) -> Void) {
        Task {
            let b = await Book.read().fresh(), now = Date.now, t = Self.times(b, now)
            completion(Timeline(entries: t.0.map { d in let f = b.current(d); return Moment(date: d, f: f, then: b.after(f, d)) }, policy: .after(t.1)))
        }
    }
    /// A picture for each minute while minutes count, each hour while days do. And when to ask the server again
    static func times(_ b: Book, _ now: Date) -> ([Date], Date) {
        guard let f = b.current(now) else { return ([now], now.addingTimeInterval(6 * 3600)) }
        let left = f.phase(now) == .before ? f.leaves.timeIntervalSince(now) : f.lands.timeIntervalSince(now), p = f.phase(now)
        let busy = p != .before || left < 6 * 3600, ask: TimeInterval = p == .landed ? 1800 : busy ? 900 : left < 30 * 3600 ? 3600 : 6 * 3600
        // Entries fall on the minute that the count changes
        let target = p == .before ? f.leaves : f.lands, step: TimeInterval = left > 25 * 3600 ? 3600 : 60
        var l = [now], x = target.addingTimeInterval(-(left / step).rounded(.down) * step + 30 - step)
        let end = now.addingTimeInterval(min(ask + 7200, step == 60 ? 3 * 3600 : 30 * 3600))
        while x <= now { x += step }
        while x < end && l.count < 200 { l.append(x); x += step }
        for d in [f.leaves, f.lands, f.leave?.date].compactMap({ $0 }) where d > now && d < end { l.append(d.addingTimeInterval(1)) }
        return (l.sorted(), now.addingTimeInterval(ask))
    }
}

struct FaceView: View {
    @Environment(\.widgetFamily) var family
    @Environment(\.widgetRenderingMode) var mode
    var m: Moment
    var body: some View {
        Face(f: m.f, then: m.then, now: m.date, family: family)
            .widgetURL(m.f.flatMap { URL(string: "windsock-app://flight/" + ($0.id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")) })
            .containerBackground(for: .widget) { Paint(m.f, m.date).fill }
    }
}

struct FlightWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "flight", provider: Source()) { FaceView(m: $0) }
            .configurationDisplayName("Your flight").description("The flight you're on, or your next one: times, gate, seat and how it's running.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryInline, .accessoryCircular, .accessoryRectangular])
            .contentMarginsDisabled()
    }
}

/// The flight on the Lock Screen and in the Dynamic Island. The drawings are in Shared/Trip.swift
struct TripLive: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: Trip.self) { c in
            LiveCard(f: c.attributes.flight(c.state), line: c.state.saying(c.attributes, old: c.isStale), now: .now)
                .activityBackgroundTint(.deep).activitySystemActionForegroundColor(.white).widgetURL(c.attributes.url)
        } dynamicIsland: { c in
            let f = c.attributes.flight(c.state), now = Date.now
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { IslandEnd(f: f, out: true, now: now) }
                DynamicIslandExpandedRegion(.trailing) { IslandEnd(f: f, out: false, now: now) }
                DynamicIslandExpandedRegion(.center) { IslandMiddle(f: f, now: now) }
                DynamicIslandExpandedRegion(.bottom) { IslandFoot(f: f, line: c.state.saying(c.attributes, old: c.isStale), now: now) }
            } compactLeading: { IslandLeft(f: f, now: now) } compactTrailing: { IslandRight(f: f, now: now) } minimal: { IslandDot(f: f, now: now) }
                .keylineTint(.orange1).widgetURL(c.attributes.url)
        }
    }
}

@main struct Widgets: WidgetBundle { var body: some Widget { FlightWidget(); TripLive() } }
