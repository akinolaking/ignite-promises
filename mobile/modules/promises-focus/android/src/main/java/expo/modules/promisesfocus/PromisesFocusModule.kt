package expo.modules.promisesfocus

import android.app.Activity
import android.app.AlarmManager
import android.app.AlertDialog
import android.app.AutomaticZenRule
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.Condition
import android.service.notification.ZenPolicy
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// The app controls only its own short-lived automatic rule. Never call the
// global setInterruptionFilter or setNotificationPolicy methods.
private object FocusLease {
  private const val PREFS = "promises.focus.lease"
  private const val KEY = "rule"
  private val condition = Uri.parse("condition://promises/quiet-time")
  private val handler = Handler(Looper.getMainLooper())
  private var timeout: Runnable? = null
  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  private fun manager(context: Context) = requireNotNull(context.getSystemService(NotificationManager::class.java))
  private fun alarm(context: Context) = requireNotNull(context.getSystemService(AlarmManager::class.java))
  private fun pending(context: Context) = PendingIntent.getBroadcast(
    context, 0, Intent(context, FocusExpiry::class.java).setAction("expo.modules.promisesfocus.EXPIRE"),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  fun status(context: Context): String {
    if (Build.VERSION.SDK_INT < 29) return "unavailable"
    val nm = manager(context)
    return when {
      !nm.isNotificationPolicyAccessGranted -> "permission"
      nm.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL -> "already-active"
      else -> "available"
    }
  }
  @Synchronized fun stop(context: Context): Boolean {
    val id = prefs(context).getString(KEY, null)
    if (id == null) {
      timeout?.let { handler.removeCallbacks(it) }
      timeout = null
      alarm(context).cancel(pending(context))
      return true
    }
    if (Build.VERSION.SDK_INT < 29) return false
    val nm = manager(context)
    // Permission can be withdrawn during a session. Keep the lease identifier
    // for next launch; don't silently report success when cleanup is blocked.
    if (!nm.isNotificationPolicyAccessGranted) return false
    return try {
      if (nm.getAutomaticZenRule(id) != null) {
        nm.setAutomaticZenRuleState(id, Condition(condition, "Promises quiet time ended", Condition.STATE_FALSE))
        if (!nm.removeAutomaticZenRule(id)) return false
      }
      timeout?.let { handler.removeCallbacks(it) }
      timeout = null
      alarm(context).cancel(pending(context))
      prefs(context).edit().remove(KEY).commit()
    } catch (_: Exception) { false }
  }
  @Synchronized fun start(context: Context, minutes: Int): String {
    if (Build.VERSION.SDK_INT < 29 || minutes !in 1..15) return "unavailable"
    if (!stop(context)) return "cleanup-required"
    if (status(context) != "available") return status(context)
    val nm = manager(context)
    return try {
      val policy = ZenPolicy.Builder()
        .allowCalls(ZenPolicy.PEOPLE_TYPE_ANYONE)
        .allowRepeatCallers(true)
        .allowAlarms(true)
        .allowMedia(true)
        .allowSystem(true)
        .allowMessages(ZenPolicy.PEOPLE_TYPE_CONTACTS)
        .showPeeking(false)
        .build()
      val configuration = ComponentName(context, FocusSettingsActivity::class.java)
      @Suppress("DEPRECATION")
      val rule = if (Build.VERSION.SDK_INT >= 35) {
        AutomaticZenRule.Builder("Promises quiet time", condition)
          .setConfigurationActivity(configuration)
          .setZenPolicy(policy)
          .setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
          .setManualInvocationAllowed(false)
          .setEnabled(true)
          .build()
      } else AutomaticZenRule("Promises quiet time", null, configuration, condition,
        policy, NotificationManager.INTERRUPTION_FILTER_PRIORITY, true)
      val id = nm.addAutomaticZenRule(rule)
      if (!prefs(context).edit().putString(KEY, id).commit()) {
        nm.removeAutomaticZenRule(id)
        return "unavailable"
      }
      // Arm the independent expiry first. The activity also releases the
      // rule when leaving, even while JS is paused. OS inexact alarm fallback
      // may be delayed by power management; no exact-alarm permission is used.
      val delay = minutes * 60_000L
      alarm(context).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP,
        SystemClock.elapsedRealtime() + delay, pending(context))
      val release = Runnable { stop(context) }
      timeout = release
      handler.postDelayed(release, delay)
      nm.setAutomaticZenRuleState(id, Condition(condition, "Promises quiet time", Condition.STATE_TRUE))
      "active"
    } catch (_: Exception) {
      stop(context)
      "unavailable"
    }
  }
}

class FocusExpiry : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    FocusLease.stop(context.applicationContext)
  }
}

// The Android rule settings entry offers a safe manual exit. It never
// activates a rule from outside a consented foreground session.
class FocusSettingsActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val ended = FocusLease.stop(applicationContext)
    AlertDialog.Builder(this)
      .setTitle("Promises quiet time")
      .setMessage(if (ended) "The Promises rule is off. Start an optional session inside Promises." else "Check Do Not Disturb settings and turn off the Promises rule.")
      .setPositiveButton("Close") { _, _ -> finish() }
      .setOnCancelListener { finish() }
      .show()
  }
}

class PromisesFocusModule : Module() {
  private fun context() = appContext.reactContext?.applicationContext
  override fun definition() = ModuleDefinition {
    Name("PromisesFocus")
    OnCreate { context()?.let { FocusLease.stop(it) } }
    OnActivityEntersBackground { context()?.let { FocusLease.stop(it) } }
    OnActivityDestroys { context()?.let { FocusLease.stop(it) } }
    OnDestroy { context()?.let { FocusLease.stop(it) } }
    Function("status") { context()?.let { FocusLease.status(it) } ?: "unavailable" }
    Function("openSettings") {
      val activity = appContext.currentActivity ?: return@Function false
      try {
        activity.startActivity(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
        true
      } catch (_: Exception) { false }
    }
    Function("start") { minutes: Int -> context()?.let { FocusLease.start(it, minutes) } ?: "unavailable" }
    Function("stop") { context()?.let { FocusLease.stop(it) } ?: false }
  }
}
