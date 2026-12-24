import Foundation
import SwiftUI
import WidgetKit

private struct Snapshot: TimelineEntry {
  let date: Date
  var daily: String = ""
  var prayer: String = ""
  var title: String = ""
  var playing: Bool = false
  var expiry: Date?
}

private struct Provider: TimelineProvider {
  let kind: String

  func placeholder(in context: Context) -> Snapshot { Snapshot(date: Date()) }

  func getSnapshot(in context: Context, completion: @escaping (Snapshot) -> Void) {
    completion(context.isPreview ? placeholder(in: context) : current())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<Snapshot>) -> Void) {
    let now = current()
    var entries = [now]
    if let expiry = now.expiry { entries.append(Snapshot(date: expiry)) }
    completion(Timeline(entries: entries, policy: .never))
  }

  private func current() -> Snapshot {
    let now = Date()
    let empty = Snapshot(date: now)
    guard let store = UserDefaults(suiteName: "group.com.onenetservers.ignitepromises.widgets"),
          let raw = store.string(forKey: kind),
          let values = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any]
    else { return empty }
    if kind == "reminders" {
      return Snapshot(date: now, daily: values["daily"] as? String ?? "",
                      prayer: values["prayer"] as? String ?? "")
    }
    guard let updated = store.object(forKey: "updated") as? Date,
          let title = values["title"] as? String,
          updated <= now, updated.addingTimeInterval(900) > now else { return empty }
    return Snapshot(date: now, title: title, playing: values["playing"] as? Bool ?? false,
                    expiry: updated.addingTimeInterval(900))
  }
}

private let ink = Color(red: 0.07, green: 0.09, blue: 0.17)
private let indigo = Color(red: 0.23, green: 0.26, blue: 0.83)
private let mist = Color(red: 0.95, green: 0.96, blue: 0.99)
private let dusk = LinearGradient(colors: [ink, Color(red: 0.13, green: 0.15, blue: 0.36), indigo],
                                  startPoint: .bottomLeading, endPoint: .topTrailing)

private extension View {
  @ViewBuilder func canvas<Backdrop: View>(_ backdrop: Backdrop) -> some View {
    if #available(iOS 17.0, *) {
      self.containerBackground(for: .widget) { backdrop }
    } else {
      self.padding(15).background(backdrop)
    }
  }
}

private struct RemindersView: View {
  let entry: Snapshot
  @Environment(\.widgetFamily) private var family

  private func row(_ label: String, _ time: String) -> some View {
    HStack {
      Text(label)
      Spacer(minLength: 4)
      Text(time.isEmpty ? "Off" : time).monospacedDigit().foregroundColor(indigo)
    }.font(.system(size: 16)).lineLimit(1).minimumScaleFactor(0.8)
      .frame(maxHeight: .infinity).contentShape(Rectangle())
  }

  var body: some View {
    VStack(spacing: 3) {
      HStack {
        Text(entry.daily.isEmpty && entry.prayer.isEmpty ? "Set reminders" : "Reminders")
          .font(.system(size: 14)).lineLimit(1).minimumScaleFactor(0.85)
        Spacer()
        Image(systemName: "chevron.right").font(.caption)
      }.foregroundColor(indigo)
      if family == .systemMedium {
        Link(destination: URL(string: "ignitepromises://widget/check")!) { row("Check in", entry.daily) }
        Divider()
        Link(destination: URL(string: "ignitepromises://widget/prayer")!) { row("Pray", entry.prayer) }
      } else {
        row("Check in", entry.daily)
        Divider()
        row("Prayer", entry.prayer)
      }
    }.foregroundColor(ink).privacySensitive().canvas(mist)
      .widgetURL(URL(string: "ignitepromises://widget/reminders"))
  }
}

private struct PlayerView: View {
  let entry: Snapshot
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack {
        Text(entry.title.isEmpty ? "Worship" : (entry.playing ? "Now playing" : "Paused"))
          .font(.system(size: 13))
        Spacer()
        Image(systemName: "waveform").font(.title3)
      }.foregroundColor(.white.opacity(0.88))
      Text(entry.title.isEmpty ? "Choose music" : entry.title)
        .font(.system(size: 18)).minimumScaleFactor(0.85).lineLimit(2)
        .frame(maxHeight: .infinity).privacySensitive()
      Text("Open player  ›").font(.system(size: 13)).foregroundColor(.white.opacity(0.88))
    }.foregroundColor(.white).canvas(dusk)
      .widgetURL(URL(string: "ignitepromises://widget/player"))
  }
}

private struct DailyReminders: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "reminders", provider: Provider(kind: "reminders")) { RemindersView(entry: $0) }
      .configurationDisplayName("Daily reminders")
      .description("See your check-in and prayer times.")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}

private struct WorshipPlayer: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "music", provider: Provider(kind: "music")) { PlayerView(entry: $0) }
      .configurationDisplayName("Worship player")
      .description("See the current track and open your player.")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}

@main
struct PromisesHome: WidgetBundle {
  var body: some Widget {
    DailyReminders()
    WorshipPlayer()
  }
}
