package com.dailyos.daily_os_app

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.Calendar
import java.util.Locale

/**
 * Quiet daily evening Shutdown reminder.
 * Fires once at the configured evening hour/minute ONLY if the logical day has not been sealed yet,
 * then automatically schedules the next evening's reminder.
 */
class ShutdownReminderReceiver : BroadcastReceiver() {

    companion object {
        const val PREFS_NAME = "daily_os_shutdown_reminder"
        const val KEY_ENABLED = "enabled"
        const val KEY_HOUR = "hour"
        const val KEY_MINUTE = "minute"
        const val KEY_RESET_HOUR = "reset_hour"
        const val KEY_SEALED_DATE = "sealed_date"
        const val KEY_PENDING_OPEN = "pending_open_shutdown"

        const val CHANNEL_ID = "daily_os_shutdown_reminder"
        const val NOTIF_ID = 4120
        const val REQ_ALARM = 4121
        const val EXTRA_OPEN_SHUTDOWN = "com.dailyos.EXTRA_OPEN_SHUTDOWN"

        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Evening Shutdown",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "Single quiet evening prompt when today has not been sealed yet"
                setShowBadge(true)
            }
            nm.createNotificationChannel(ch)
        }

        fun schedule(
            context: Context,
            enabled: Boolean,
            hour: Int = 21,
            minute: Int = 30,
            dayResetHour: Int = 4,
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putBoolean(KEY_ENABLED, enabled)
                .putInt(KEY_HOUR, hour.coerceIn(0, 23))
                .putInt(KEY_MINUTE, minute.coerceIn(0, 59))
                .putInt(KEY_RESET_HOUR, dayResetHour.coerceIn(0, 6))
                .apply()

            if (!enabled) {
                cancel(context)
                return
            }

            ensureChannel(context)
            scheduleNextAlarm(context, hour.coerceIn(0, 23), minute.coerceIn(0, 59))
        }

        fun markSealedDate(context: Context, isoDate: String) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_SEALED_DATE, isoDate)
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
            val intent = Intent(context, ShutdownReminderReceiver::class.java)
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
    }

    override fun onReceive(context: Context, intent: Intent?) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val enabled = prefs.getBoolean(KEY_ENABLED, false)
        if (!enabled) return

        val hour = prefs.getInt(KEY_HOUR, 21)
        val minute = prefs.getInt(KEY_MINUTE, 30)
        val resetHour = prefs.getInt(KEY_RESET_HOUR, 4)

        // Always queue tomorrow's trigger cleanly
        scheduleNextAlarm(context, hour, minute)

        val todayIso = currentLogicalIsoDate(resetHour)
        val sealedDate = prefs.getString(KEY_SEALED_DATE, null)
        if (sealedDate == todayIso) {
            return
        }

        ensureChannel(context)
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_SHUTDOWN, true)
        }
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val contentPi = PendingIntent.getActivity(context, NOTIF_ID, launchIntent, piFlags)

        val voiceIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(FocusDriftReceiver.EXTRA_OPEN_VOICE_RITUAL, "evening_shutdown")
        }
        val voicePi = PendingIntent.getActivity(context, NOTIF_ID + 1, voiceIntent, piFlags)

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }

        @Suppress("DEPRECATION")
        val notif = builder
            .setSmallIcon(R.drawable.ic_sleep_moon)
            .setContentTitle("Seal Today · 60s Shutdown")
            .setContentText("Close open loops, log vitals, and arm tomorrow's Top 3.")
            .setAutoCancel(true)
            .setContentIntent(contentPi)
            .addAction(0, "Voice (60s)", voicePi)
            .build()

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        try {
            nm.notify(NOTIF_ID, notif)
        } catch (_: SecurityException) {
            // Notification permission revoked
        }
    }
}
