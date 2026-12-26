package com.dailyos.daily_os_app

import android.app.AlarmManager
import android.app.AppOpsManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Process
import java.util.Calendar
import java.util.Locale

/**
 * Quiet afternoon Focus Drift guardrail (opt-in in Settings).
 * Checks once per afternoon (default 15:00) whether today's Android screen time
 * crossed the configured limit while no Focus/Top 3 progress has been logged yet.
 * Fires at most 1 quiet notification per day whose tap launches Focus Zen Mode.
 */
class FocusDriftReceiver : BroadcastReceiver() {

    companion object {
        const val PREFS_NAME = "daily_os_focus_drift"
        const val KEY_ENABLED = "enabled"
        const val KEY_HOUR = "hour"
        const val KEY_MINUTE = "minute"
        const val KEY_LIMIT_MINS = "limit_mins"
        const val KEY_RESET_HOUR = "reset_hour"
        const val KEY_PROGRESS_DATE = "progress_date"
        const val KEY_NOTIFIED_DATE = "notified_date"
        const val KEY_PENDING_OPEN_FOCUS = "pending_open_focus"

        const val CHANNEL_ID = "daily_os_focus_drift"
        const val NOTIF_ID = 4130
        const val REQ_ALARM = 4131
        const val EXTRA_OPEN_FOCUS_ZEN = "com.dailyos.EXTRA_OPEN_FOCUS_ZEN"
        const val EXTRA_OPEN_VOICE_RITUAL = "com.dailyos.EXTRA_OPEN_VOICE_RITUAL"
        const val KEY_PENDING_VOICE_RITUAL = "pending_voice_ritual"

        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Focus Drift Guardrail",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "Single quiet afternoon nudge if screen time spikes before deep work"
                setShowBadge(false)
            }
            nm.createNotificationChannel(ch)
        }

        fun schedule(
            context: Context,
            enabled: Boolean,
            hour: Int = 15,
            minute: Int = 0,
            limitMins: Int = 120,
            dayResetHour: Int = 4,
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putBoolean(KEY_ENABLED, enabled)
                .putInt(KEY_HOUR, hour.coerceIn(0, 23))
                .putInt(KEY_MINUTE, minute.coerceIn(0, 59))
                .putInt(KEY_LIMIT_MINS, limitMins.coerceIn(30, 600))
                .putInt(KEY_RESET_HOUR, dayResetHour.coerceIn(0, 6))
                .apply()

            if (!enabled) {
                cancel(context)
                return
            }

            ensureChannel(context)
            scheduleNextAlarm(context, hour.coerceIn(0, 23), minute.coerceIn(0, 59))
        }

        fun markProgressActive(context: Context, isoDate: String) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_PROGRESS_DATE, isoDate)
                .apply()
            cancelNotification(context)
        }

        fun cancelNotification(context: Context) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(NOTIF_ID)
        }

        fun cancel(context: Context) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            am.cancel(buildAlarmPendingIntent(context))
            cancelNotification(context)
        }

        private fun buildAlarmPendingIntent(context: Context): PendingIntent {
            val intent = Intent(context, FocusDriftReceiver::class.java)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            return PendingIntent.getBroadcast(context, REQ_ALARM, intent, flags)
        }

        private fun scheduleNextAlarm(context: Context, hour: Int, minute: Int) {
            val now = Calendar.getInstance()
            val target = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, hour)
                set(Calendar.MINUTE, minute)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
                if (!after(now)) {
                    add(Calendar.DAY_OF_YEAR, 1)
                }
            }
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val pi = buildAlarmPendingIntent(context)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, target.timeInMillis, pi)
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, target.timeInMillis, pi)
                }
            } catch (_: Exception) {
                // Ignore restricted OEM alarm scheduling errors
            }
        }

        private fun currentLogicalIsoDate(resetHour: Int): String {
            val cal = Calendar.getInstance()
            if (cal.get(Calendar.HOUR_OF_DAY) < resetHour) {
                cal.add(Calendar.DAY_OF_YEAR, -1)
            }
            return String.format(
                Locale.US,
                "%04d-%02d-%02d",
                cal.get(Calendar.YEAR),
                cal.get(Calendar.MONTH) + 1,
                cal.get(Calendar.DAY_OF_MONTH),
            )
        }

        private fun hasUsageAccess(context: Context): Boolean {
            return try {
                val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
                val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    appOps.unsafeCheckOpNoThrow(
                        AppOpsManager.OPSTR_GET_USAGE_STATS,
                        Process.myUid(),
                        context.packageName,
                    )
                } else {
                    @Suppress("DEPRECATION")
                    appOps.checkOpNoThrow(
                        AppOpsManager.OPSTR_GET_USAGE_STATS,
                        Process.myUid(),
                        context.packageName,
                    )
                }
                mode == AppOpsManager.MODE_ALLOWED
            } catch (_: Exception) {
                false
            }
        }

        private fun queryTodayScreenTimeMins(context: Context, dayResetHour: Int): Int? {
            if (!hasUsageAccess(context)) return null
            return try {
                val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
                val nowMs = System.currentTimeMillis()
                val startCal = Calendar.getInstance().apply {
                    if (get(Calendar.HOUR_OF_DAY) < dayResetHour) {
                        add(Calendar.DAY_OF_YEAR, -1)
                    }
                    set(Calendar.HOUR_OF_DAY, dayResetHour)
                    set(Calendar.MINUTE, 0)
                    set(Calendar.SECOND, 0)
                    set(Calendar.MILLISECOND, 0)
                }
                val startMs = startCal.timeInMillis
                val events = usm.queryEvents(startMs, nowMs)
                val event = UsageEvents.Event()
                val activeStart = mutableMapOf<String, Long>()
                var totalMs = 0L

                while (events.hasNextEvent()) {
                    events.getNextEvent(event)
                    val pkg = event.packageName ?: continue
                    if (pkg == "com.android.systemui" || pkg.contains("launcher")) continue
                    val type = event.eventType
                    val isResume = type == UsageEvents.Event.ACTIVITY_RESUMED ||
                        @Suppress("DEPRECATION") (type == UsageEvents.Event.MOVE_TO_FOREGROUND)
                    val isPause = type == UsageEvents.Event.ACTIVITY_PAUSED ||
                        type == UsageEvents.Event.ACTIVITY_STOPPED ||
                        @Suppress("DEPRECATION") (type == UsageEvents.Event.MOVE_TO_BACKGROUND)
                    if (isResume) {
                        activeStart[pkg] = event.timeStamp
                    } else if (isPause) {
                        val started = activeStart.remove(pkg)
                        if (started != null && event.timeStamp > started) {
                            totalMs += (event.timeStamp - started).coerceAtMost(4 * 60 * 60_000L)
                        }
                    }
                }
                for ((_, started) in activeStart) {
                    if (nowMs > started) {
                        totalMs += (nowMs - started).coerceAtMost(4 * 60 * 60_000L)
                    }
                }
                (totalMs / 60_000L).toInt().coerceIn(0, 1440)
            } catch (_: Exception) {
                null
            }
        }
    }

    override fun onReceive(context: Context, intent: Intent?) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(KEY_ENABLED, false)) return

        val hour = prefs.getInt(KEY_HOUR, 15)
        val minute = prefs.getInt(KEY_MINUTE, 0)
        val limitMins = prefs.getInt(KEY_LIMIT_MINS, 120)
        val resetHour = prefs.getInt(KEY_RESET_HOUR, 4)

        // Always arm tomorrow's afternoon check
        scheduleNextAlarm(context, hour, minute)

        val todayIso = currentLogicalIsoDate(resetHour)
        if (prefs.getString(KEY_PROGRESS_DATE, null) == todayIso) return
        if (prefs.getString(KEY_NOTIFIED_DATE, null) == todayIso) return

        val screenMins = queryTodayScreenTimeMins(context, resetHour) ?: return
        if (screenMins < limitMins) return

        prefs.edit().putString(KEY_NOTIFIED_DATE, todayIso).apply()

        val h = screenMins / 60
        val m = screenMins % 60
        val durLabel = if (h > 0) {
            if (m > 0) "${h}h ${m}m" else "${h}h"
        } else {
            "${m}m"
        }

        ensureChannel(context)
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_FOCUS_ZEN, true)
        }
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val contentPi = PendingIntent.getActivity(context, NOTIF_ID, launchIntent, piFlags)

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }

        val notif = builder
            .setSmallIcon(R.drawable.ic_sleep_moon)
            .setContentTitle("$durLabel on phone · Reset the loop")
            .setContentText("Tap to launch a distraction-free 25m Focus Zen sprint.")
            .setAutoCancel(true)
            .setContentIntent(contentPi)
            .build()

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        try {
            nm.notify(NOTIF_ID, notif)
        } catch (_: SecurityException) {
            // Notification permission revoked
        }
    }
}
