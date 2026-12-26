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
 * Quiet Bedtime Wind-down cue.
 * Fires once daily (bedtime minus leadMins, default 22:30 for 23:00 bedtime)
 * ONLY if SleepWatchService isn't already running for tonight.
 * Provides a direct "Start Sleep Watch" action right in the notification shade.
 */
class BedtimeCueReceiver : BroadcastReceiver() {

    companion object {
        const val PREFS_NAME = "daily_os_bedtime_cue"
        const val KEY_ENABLED = "enabled"
        const val KEY_BEDTIME_HOUR = "bedtime_hour"
        const val KEY_BEDTIME_MINUTE = "bedtime_minute"
        const val KEY_LEAD_MINS = "lead_mins"
        const val KEY_RESET_HOUR = "reset_hour"
        const val KEY_NOTIFIED_DATE = "notified_date"
        const val KEY_PENDING_OPEN_BEDTIME = "pending_open_bedtime"
        const val KEY_PENDING_STARTED_FROM_NOTIF_MS = "pending_started_from_notif_ms"
        const val KEY_PENDING_STARTED_TARGET_DATE = "pending_started_target_date"
        const val KEY_PENDING_STARTED_ISO = "pending_started_iso"

        const val CHANNEL_ID = "daily_os_bedtime_cue"
        const val NOTIF_ID = 4140
        const val REQ_ALARM = 4141
        const val REQ_ACTION_START = 4142
        const val EXTRA_OPEN_BEDTIME = "com.dailyos.EXTRA_OPEN_BEDTIME"
        const val ACTION_START_SLEEP_WATCH = "com.dailyos.ACTION_START_SLEEP_WATCH"

        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Bedtime Wind-down",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "Gentle cue before target bedtime to dim screens and start Sleep Watch"
                setShowBadge(false)
            }
            nm.createNotificationChannel(ch)
        }

        fun schedule(
            context: Context,
            enabled: Boolean,
            bedtimeHour: Int = 23,
            bedtimeMinute: Int = 0,
            leadMins: Int = 30,
            dayResetHour: Int = 4,
        ) {
            val bH = bedtimeHour.coerceIn(0, 23)
            val bM = bedtimeMinute.coerceIn(0, 59)
            val lead = leadMins.coerceIn(10, 120)
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putBoolean(KEY_ENABLED, enabled)
                .putInt(KEY_BEDTIME_HOUR, bH)
                .putInt(KEY_BEDTIME_MINUTE, bM)
                .putInt(KEY_LEAD_MINS, lead)
                .putInt(KEY_RESET_HOUR, dayResetHour.coerceIn(0, 6))
                .apply()

            if (!enabled) {
                cancel(context)
                return
            }
            ensureChannel(context)
            scheduleNextAlarm(context, bH, bM, lead)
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
            val intent = Intent(context, BedtimeCueReceiver::class.java)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            return PendingIntent.getBroadcast(context, REQ_ALARM, intent, flags)
        }

        private fun scheduleNextAlarm(context: Context, bedtimeHour: Int, bedtimeMinute: Int, leadMins: Int) {
            val totalMins = ((bedtimeHour * 60 + bedtimeMinute) - leadMins + 1440) % 1440
            val triggerHour = totalMins / 60
            val triggerMin = totalMins % 60
            val now = Calendar.getInstance()
            val target = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, triggerHour)
                set(Calendar.MINUTE, triggerMin)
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
        if (!prefs.getBoolean(KEY_ENABLED, false)) return

        val bH = prefs.getInt(KEY_BEDTIME_HOUR, 23)
        val bM = prefs.getInt(KEY_BEDTIME_MINUTE, 0)
        val lead = prefs.getInt(KEY_LEAD_MINS, 30)
        val resetHour = prefs.getInt(KEY_RESET_HOUR, 4)

        // Always arm tomorrow's bedtime cue
        scheduleNextAlarm(context, bH, bM, lead)

        // Skip if SleepWatchService is already active tonight
        val sleepPrefs = context.getSharedPreferences(SleepWatchService.PREFS_NAME, Context.MODE_PRIVATE)
        if (sleepPrefs.getBoolean(SleepWatchService.KEY_ACTIVE, false)) return

        val todayIso = currentLogicalIsoDate(resetHour)
        if (prefs.getString(KEY_NOTIFIED_DATE, null) == todayIso) return
        prefs.edit().putString(KEY_NOTIFIED_DATE, todayIso).apply()

        ensureChannel(context)
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_BEDTIME, true)
        }
        val contentPi = PendingIntent.getActivity(context, NOTIF_ID, launchIntent, piFlags)

        val startSleepIntent = Intent(context, NotificationActionReceiver::class.java).apply {
            action = ACTION_START_SLEEP_WATCH
        }
        val startSleepPi = PendingIntent.getBroadcast(context, REQ_ACTION_START, startSleepIntent, piFlags)

        val bedtimeStr = String.format(Locale.US, "%02d:%02d", bH, bM)
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }

        @Suppress("DEPRECATION")
        val notif = builder
            .setSmallIcon(R.drawable.ic_sleep_moon)
            .setContentTitle("Wind down · Bedtime at $bedtimeStr")
            .setContentText("In ${lead}m — dim screens and start Sleep Watch when ready.")
            .setAutoCancel(true)
            .setContentIntent(contentPi)
            .addAction(0, "Start Sleep Watch", startSleepPi)
            .setCategory(Notification.CATEGORY_REMINDER)
            .build()

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        try {
            nm.notify(NOTIF_ID, notif)
        } catch (_: SecurityException) {
            // Notification permission revoked
        }
    }
}
