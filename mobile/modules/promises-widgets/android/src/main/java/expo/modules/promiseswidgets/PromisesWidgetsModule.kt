package expo.modules.promiseswidgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

private const val STORE = "promises.widgets"
private const val MAX_AGE_MS = 15 * 60 * 1000L

class PromisesWidgetsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PromisesWidgets")
    Function("update") { key: String, payload: String ->
      appContext.reactContext?.applicationContext?.let { context ->
        val prefs = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
        val edits = prefs.edit()
        when (key) {
          "clear" -> edits.clear()
          "reminders" -> edits.putString(key, payload)
          "music" -> edits.putString(key, payload).putLong("updated", System.currentTimeMillis())
          else -> return@let
        }
        edits.apply()
        val manager = AppWidgetManager.getInstance(context)
        if (key != "music") Reminders().refresh(context, manager)
        if (key != "reminders") Music().refresh(context, manager)
      }
      Unit
    }
  }
}

private fun open(context: Context, route: String): PendingIntent {
  val intent = Intent(Intent.ACTION_VIEW, Uri.parse("ignitepromises://widget/$route"))
    .setClassName(context, context.packageName + ".MainActivity")
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
  return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
}

abstract class Widget(private val key: String, private val layout: Int) : AppWidgetProvider() {
  fun refresh(context: Context, manager: AppWidgetManager) {
    onUpdate(context, manager, manager.getAppWidgetIds(ComponentName(context, javaClass)))
  }

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    if (ids.isEmpty()) return
    val prefs = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
    val age = System.currentTimeMillis() - prefs.getLong("updated", 0L)
    val data = if (key == "music" && age !in 0L until MAX_AGE_MS) JSONObject()
      else runCatching { JSONObject(prefs.getString(key, "{}") ?: "{}") }.getOrDefault(JSONObject())
    val views = RemoteViews(context.packageName, layout)
    render(context, views, data)
    manager.updateAppWidget(ids, views)
  }

  abstract fun render(context: Context, views: RemoteViews, data: JSONObject)
}

class Reminders : Widget("reminders", R.layout.promises_reminder) {
  override fun render(context: Context, views: RemoteViews, data: JSONObject) {
    val daily = data.optString("daily")
    val prayer = data.optString("prayer")
    val action = if (daily.isEmpty() && prayer.isEmpty()) "Set reminders   ›" else "Reminders   ›"
    views.setTextViewText(R.id.promises_label, action)
    views.setTextViewText(R.id.promises_first, if (daily.isEmpty()) "Check in" else "Check in   ·   $daily")
    views.setTextViewText(R.id.promises_second, if (prayer.isEmpty()) "Pray" else "Pray   ·   $prayer")
    views.setOnClickPendingIntent(R.id.promises_root, open(context, "reminders"))
    views.setOnClickPendingIntent(R.id.promises_label, open(context, "reminders"))
    views.setOnClickPendingIntent(R.id.promises_first, open(context, "check"))
    views.setOnClickPendingIntent(R.id.promises_second, open(context, "prayer"))
  }
}

class Music : Widget("music", R.layout.promises_music) {
  override fun render(context: Context, views: RemoteViews, data: JSONObject) {
    val title = data.optString("title")
    val label = when {
      title.isEmpty() -> "Worship"
      data.optBoolean("playing") -> "Now playing"
      else -> "Paused"
    }
    views.setTextViewText(R.id.promises_label, label)
    views.setTextViewText(R.id.promises_first, title.ifEmpty { "Choose music" })
    views.setOnClickPendingIntent(R.id.promises_root, open(context, "player"))
  }
}
