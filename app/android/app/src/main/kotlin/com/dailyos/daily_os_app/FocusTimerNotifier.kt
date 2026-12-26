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

/**
 * Manages the ongoing Focus Timer notification (with native chronometer countdown)
 * and the exact completion alert when a Pomodoro finishes in the background.
 */
object FocusTimerNotifier {
    const val PREFS_NAME = "daily_os_focus_timer"
    const val KEY_ACTIVE = "active"
    const val KEY_RUNNING = "running"
    const val KEY_MODE = "mode"
    const val KEY_LABEL = "label"
    const val KEY_TASK_ID = "task_id"
    const val KEY_TARGET_SEC = "target_sec"
    const val KEY_ELAPSED_SEC = "elapsed_sec"
    const val KEY_UPDATED_AT_MS = "updated_at_ms"
    const val KEY_PENDING_ACTION = "pending_action"

    const val CHANNEL_ONGOING_ID = "daily_os_focus_ongoing"
    const val CHANNEL_DONE_ID = "daily_os_focus_done"
    const val NOTIF_ONGOING_ID = 4150
    const val NOTIF_DONE_ID = 4151
    const val REQ_DONE_ALARM = 4152
    const val REQ_ACTION_PAUSE = 4153
    const val REQ_ACTION_FINISH = 4154
    const val REQ_ACTION_LOG_DONE = 4155
    const val REQ_ACTION_BREAK = 4156
    const val REQ_ACTION_CONTINUE = 4157

    const val ACTION_PAUSE_RESUME = "com.dailyos.ACTION_FOCUS_PAUSE_RESUME"
    const val ACTION_FINISH_LOG = "com.dailyos.ACTION_FOCUS_FINISH_LOG"
    const val ACTION_LOG_AND_DONE = "com.dailyos.ACTION_FOCUS_LOG_AND_DONE"
    const val ACTION_BREAK_5M = "com.dailyos.ACTION_FOCUS_BREAK_5M"
    const val ACTION_KEEP_GOING = "com.dailyos.ACTION_FOCUS_KEEP_GOING"
    const val EXTRA_FOCUS_ACTION = "com.dailyos.EXTRA_FOCUS_ACTION"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val ongoing = NotificationChannel(
            CHANNEL_ONGOING_ID,
            "Active Focus Timer",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Silent live countdown while a focus sprint is running"
            setShowBadge(false)
        }
        val done = NotificationChannel(
            CHANNEL_DONE_ID,
            "Focus Sprint Complete",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "Alerts when a Pomodoro focus session completes"
            setShowBadge(true)
            enableVibration(true)
        }
        nm.createNotificationChannel(ongoing)
        nm.createNotificationChannel(done)
    }

    fun update(
        context: Context,
        active: Boolean,
        running: Boolean,
        mode: String,
        label: String,
        taskId: String?,
        targetSec: Int,
        elapsedSec: Int,
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!active) {
            prefs.edit().putBoolean(KEY_ACTIVE, false).putBoolean(KEY_RUNNING, false).apply()
            cancelAll(context)
            return
        }

        val nowMs = System.currentTimeMillis()
        prefs.edit()
            .putBoolean(KEY_ACTIVE, true)
            .putBoolean(KEY_RUNNING, running)
            .putString(KEY_MODE, mode)
            .putString(KEY_LABEL, label)
            .putString(KEY_TASK_ID, taskId ?: "")
            .putInt(KEY_TARGET_SEC, targetSec)
            .putInt(KEY_ELAPSED_SEC, elapsedSec)
            .putLong(KEY_UPDATED_AT_MS, nowMs)
            .apply()

        ensureChannels(context)
        cancelDoneAlarm(context)

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(NOTIF_DONE_ID)

        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(FocusDriftReceiver.EXTRA_OPEN_FOCUS_ZEN, true)
        }
        val openPi = PendingIntent.getActivity(context, NOTIF_ONGOING_ID, openIntent, piFlags)

        val pauseIntent = Intent(context, NotificationActionReceiver::class.java).apply {
            action = ACTION_PAUSE_RESUME
        }
        val pausePi = PendingIntent.getBroadcast(context, REQ_ACTION_PAUSE, pauseIntent, piFlags)

        val finishIntent = Intent(context, NotificationActionReceiver::class.java).apply {
            action = ACTION_FINISH_LOG
        }
        val finishPi = PendingIntent.getBroadcast(context, REQ_ACTION_FINISH, finishIntent, piFlags)

        val isPomodoro = mode == "pomodoro"
        val remSec = (targetSec - elapsedSec).coerceAtLeast(0)

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, CHANNEL_ONGOING_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }

        val statusTitle = if (running) label else "$label · Paused"
        val statusText = when {
            !running && isPomodoro -> "${remSec / 60}:${(remSec % 60).toString().padStart(2, '0')} remaining"
            !running -> "${elapsedSec / 60}:${(elapsedSec % 60).toString().padStart(2, '0')} elapsed"
            isPomodoro -> "Focus sprint in progress"
            else -> "Stopwatch running"
        }

        builder
            .setSmallIcon(R.drawable.ic_sleep_moon)
            .setContentTitle(statusTitle)
            .setContentText(statusText)
            .setOngoing(running)
            .setOnlyAlertOnce(true)
            .setContentIntent(openPi)
            .setCategory(Notification.CATEGORY_PROGRESS)

        if (running) {
            if (isPomodoro && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                builder.setUsesChronometer(true)
                builder.setChronometerCountDown(true)
                builder.setWhen(nowMs + remSec * 1000L)
                builder.setShowWhen(true)
            } else {
                builder.setUsesChronometer(true)
                builder.setWhen(nowMs - elapsedSec * 1000L)
                builder.setShowWhen(true)
            }
        } else {
            builder.setUsesChronometer(false)
            builder.setShowWhen(false)
        }

        @Suppress("DEPRECATION")
        builder.addAction(0, if (running) "Pause" else "Resume", pausePi)
        @Suppress("DEPRECATION")
        builder.addAction(0, "Finish & Log", finishPi)

        try {
            nm.notify(NOTIF_ONGOING_ID, builder.build())
        } catch (_: SecurityException) {
            // Permission revoked
        }

        if (running && isPomodoro && remSec > 0) {
            scheduleDoneAlarm(context, nowMs + remSec * 1000L)
        }
    }

    private fun scheduleDoneAlarm(context: Context, triggerAtMs: Long) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = buildDoneAlarmPi(context)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            }
        } catch (_: SecurityException) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                }
            } catch (_: Exception) {
                // Ignore
            }
        }
    }

    private fun buildDoneAlarmPi(context: Context): PendingIntent {
        val intent = Intent(context, FocusTimerDoneReceiver::class.java)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        return PendingIntent.getBroadcast(context, REQ_DONE_ALARM, intent, flags)
    }

    private fun cancelDoneAlarm(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        am.cancel(buildDoneAlarmPi(context))
    }

    fun cancelAll(context: Context) {
        cancelDoneAlarm(context)
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(NOTIF_ONGOING_ID)
        nm.cancel(NOTIF_DONE_ID)
    }
}

class FocusTimerDoneReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val prefs = context.getSharedPreferences(FocusTimerNotifier.PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(FocusTimerNotifier.KEY_ACTIVE, false)) return
        if (!prefs.getBoolean(FocusTimerNotifier.KEY_RUNNING, false)) return
        if (prefs.getString(FocusTimerNotifier.KEY_MODE, "pomodoro") != "pomodoro") return

        val label = prefs.getString(FocusTimerNotifier.KEY_LABEL, "Deep Work") ?: "Deep Work"
        val taskId = prefs.getString(FocusTimerNotifier.KEY_TASK_ID, "") ?: ""
        val targetMins = (prefs.getInt(FocusTimerNotifier.KEY_TARGET_SEC, 1500) / 60).coerceAtLeast(1)

        FocusTimerNotifier.ensureChannels(context)
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(FocusTimerNotifier.NOTIF_ONGOING_ID)

        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(FocusDriftReceiver.EXTRA_OPEN_FOCUS_ZEN, true)
        }
        val openPi = PendingIntent.getActivity(context, FocusTimerNotifier.NOTIF_DONE_ID, openIntent, piFlags)

        val logDoneIntent = Intent(context, NotificationActionReceiver::class.java).apply {
            action = if (taskId.isNotEmpty()) FocusTimerNotifier.ACTION_LOG_AND_DONE else FocusTimerNotifier.ACTION_FINISH_LOG
        }
        val logDonePi = PendingIntent.getBroadcast(context, FocusTimerNotifier.REQ_ACTION_LOG_DONE, logDoneIntent, piFlags)

        val breakIntent = Intent(context, NotificationActionReceiver::class.java).apply {
            action = FocusTimerNotifier.ACTION_BREAK_5M
        }
        val breakPi = PendingIntent.getBroadcast(context, FocusTimerNotifier.REQ_ACTION_BREAK, breakIntent, piFlags)

        val keepGoingIntent = Intent(context, NotificationActionReceiver::class.java).apply {
            action = FocusTimerNotifier.ACTION_KEEP_GOING
        }
        val keepGoingPi = PendingIntent.getBroadcast(context, FocusTimerNotifier.REQ_ACTION_CONTINUE, keepGoingIntent, piFlags)

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, FocusTimerNotifier.CHANNEL_DONE_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }

        @Suppress("DEPRECATION")
        val notif = builder
            .setSmallIcon(R.drawable.ic_sleep_moon)
            .setContentTitle("${targetMins}m Focus Complete · Log session?")
            .setContentText(label)
            .setAutoCancel(true)
            .setContentIntent(openPi)
            .addAction(0, if (taskId.isNotEmpty()) "Log & Done" else "Log Session", logDonePi)
            .addAction(0, "+5m Break", breakPi)
            .addAction(0, "Keep Going", keepGoingPi)
            .setCategory(Notification.CATEGORY_ALARM)
            .build()

        try {
            nm.notify(FocusTimerNotifier.NOTIF_DONE_ID, notif)
        } catch (_: SecurityException) {
            // Permission revoked
        }
    }
}
