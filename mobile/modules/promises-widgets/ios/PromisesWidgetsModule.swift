import Foundation
import ExpoModulesCore
import WidgetKit

public class PromisesWidgetsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PromisesWidgets")
    Function("update") { (key: String, payload: String) -> Void in
      guard let store = UserDefaults(suiteName: "group.com.onenetservers.ignitepromises.widgets") else { return }
      switch key {
      case "clear":
        store.removeObject(forKey: "music")
        store.removeObject(forKey: "updated")
        store.removeObject(forKey: "reminders")
        WidgetCenter.shared.reloadAllTimelines()
      case "music", "reminders":
        if store.string(forKey: key) == payload && key == "reminders" { return }
        store.set(payload, forKey: key)
        if key == "music" { store.set(Date(), forKey: "updated") }
        WidgetCenter.shared.reloadTimelines(ofKind: key)
      default: return
      }
    }
  }
}
