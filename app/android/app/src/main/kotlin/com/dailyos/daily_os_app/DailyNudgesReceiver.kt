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
 * Unified quiet, state-aware Android nudges:
 * - Morning Top 3 Launch Nudge (state-aware, silenced once Top 3 started/done)
 * - Due / Open Task Reminder (late afternoon check with Start Focus / Mark Done / Snooze 1h)
 * - Workout Rest Timer exact alert
 * - Scheduled Workout Cue (silenced if workout logged today)
 * - Weekly Review Trigger (once per week if review not yet sealed)
 */
object DailyNudgesManager {
    const val PREFS_NAME = "daily_os_nudges"

    // Morning Top 3
    const val KEY_MORNING_ENABLED = "morning_enabled"
    const val KEY_MORNING_HOUR = "morning_hour"
    const val KEY_MORNING_MIN = "morning_min"
    const val KEY_MORNING_TOP3_TEXT = "morning_top3_text"
    const val KEY_MORNING_TOP3_TASK_ID = "morning_top3_task_id"
    const val KEY_MORNING_DONE_DATE = "morning_done_date"
    const val KEY_MORNING_NOTIFIED_DATE = "morning_notified_date"

    // Due Tasks
    const val KEY_TASKS_ENABLED = "tasks_enabled"
    const val KEY_TASKS_HOUR = "tasks_hour"
    const val KEY_TASKS_MIN = "tasks_min"
    const val KEY_TASK_DUE_ID = "task_due_id"
    const val KEY_TASK_DUE_TITLE = "task_due_title"
    const val KEY_TASK_DUE_COUNT = "task_due_count"
    const val KEY_TASK_DUE_DATE = "task_due_date"
    const val KEY_TASK_NOTIFIED_DATE = "task_notified_date"
    const val KEY_PENDING_DONE_TASK_ID = "pending_done_task_id"
    const val KEY_PENDING_FOCUS_TASK_ID = "pending_focus_task_id"
    const val KEY_PENDING_FOCUS_TASK_TITLE = "pending_focus_task_title"

    // Workout Cue & Rest Timer
    const val KEY_WORKOUT_ENABLED = "workout_enabled"
    const val KEY_WORKOUT_HOUR = "workout_hour"
    const val KEY_WORKOUT_MIN = "workout_min"
    const val KEY_WORKOUT_DONE_DATE = "workout_done_date"
    const val KEY_WORKOUT_NOTIFIED_DATE = "workout_notified_date"
    const val KEY_PENDING_OPEN_WORKOUT = "pending_open_workout"

    // Weekly Review
    const val KEY_WEEKLY_ENABLED = "weekly_enabled"
    const val KEY_WEEKLY_DAY = "weekly_day" // Calendar.SUNDAY = 1
    const val KEY_WEEKLY_HOUR = "weekly_hour"
    const val KEY_WEEKLY_MIN = "weekly_min"
    const val KEY_WEEKLY_DONE_KEY = "weekly_done_key"
    const val KEY_WEEKLY_NOTIFIED_KEY = "weekly_notified_key"
    const val KEY_PENDING_OPEN_WEEKLY = "pending_open_weekly"

    const val KEY_RESET_HOUR = "reset_hour"

    // Channels
    const val CH_MORNING = "daily_os_morning_top3"
    const val CH_TASKS = "daily_os_task_reminders"
    const val CH_REST = "daily_os_workout_rest"
    const val CH_WORKOUT = "daily_os_workout_cue"
    const val CH_WEEKLY = "daily_os_weekly_review"

    // Notification IDs
    const val NOTIF_MORNING = 4160
    const val NOTIF_TASK = 4161
    const val NOTIF_REST = 4162
    const val NOTIF_WORKOUT = 4163
    const val NOTIF_WEEKLY = 4164

    // Request codes
    const val REQ_MORNING = 4170
    const val REQ_MORNING_WAKE_DELAY = 4171
    const val REQ_TASK = 4172
    const val REQ_TASK_SNOOZE = 4173
    const val REQ_REST = 4174
    const val REQ_WORKOUT = 4175
    const val REQ_WEEKLY = 4176

    // Intent kinds
    const val EXTRA_KIND = "nudge_kind"
    const val KIND_MORNING = "morning"
    const val KIND_TASK = "task"
    const val KIND_REST = "rest"
    const val KIND_WORKOUT = "workout"
    const val KIND_WEEKLY = "weekly"

    const val EXTRA_OPEN_WORKOUT = "com.dailyos.EXTRA_OPEN_WORKOUT"
    const val EXTRA_OPEN_WEEKLY = "com.dailyos.EXTRA_OPEN_WEEKLY"
    const val EXTRA_FOCUS_TASK_ID = "com.dailyos.EXTRA_FOCUS_TASK_ID"
    const val EXTRA_FOCUS_TASK_TITLE = "com.dailyos.EXTRA_FOCUS_TASK_TITLE"

    const val ACTION_TASK_MARK_DONE = "com.dailyos.ACTION_TASK_MARK_DONE"
    const val ACTION_TASK_SNOOZE_1H = "com.dailyos.ACTION_TASK_SNOOZE_1H"
    const val ACTION_TASK_START_FOCUS = "com.dailyos.ACTION_TASK_START_FOCUS"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(
            NotificationChannel(CH_MORNING, "Morning Top 3", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Quiet morning launch cue for your Top 3"
                setShowBadge(false)
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_TASKS, "Task Reminders", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Due-today task reminders with quick actions"
                setShowBadge(true)
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_REST, "Workout Rest Timer", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Exact alert when gym rest timer finishes"
                enableVibration(true)
                setShowBadge(false)
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_WORKOUT, "Workout Cue", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Optional daily workout nudge if not logged yet"
                setShowBadge(false)
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_WEEKLY, "Weekly Review", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Weekly reset reminder when review is still open"
                setShowBadge(true)
            },
        )
    }

    private fun piFlags(): Int =
        PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

    private fun buildAlarmPi(context: Context, kind: String, reqCode: Int): PendingIntent {
        val i = Intent(context, DailyNudgesReceiver::class.java).apply {
            putExtra(EXTRA_KIND, kind)
        }
        return PendingIntent.getBroadcast(context, reqCode, i, piFlags())
    }

    private fun setDailyAlarm(context: Context, kind: String, reqCode: Int, hour: Int, min: Int) {
        val now = Calendar.getInstance()
        val target = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour.coerceIn(0, 23))
            set(Calendar.MINUTE, min.coerceIn(0, 59))
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (!after(now)) add(Calendar.DAY_OF_YEAR, 1)
        }
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = buildAlarmPi(context, kind, reqCode)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, target.timeInMillis, pi)
            } else {
                am.set(AlarmManager.RTC_WAKEUP, target.timeInMillis, pi)
            }
        } catch (_: Exception) {}
    }

    private fun setWeeklyAlarm(context: Context, dayOfWeek: Int, hour: Int, min: Int) {
        val now = Calendar.getInstance()
        val target = Calendar.getInstance().apply {
            set(Calendar.DAY_OF_WEEK, dayOfWeek.coerceIn(Calendar.SUNDAY, Calendar.SATURDAY))
            set(Calendar.HOUR_OF_DAY, hour.coerceIn(0, 23))
            set(Calendar.MINUTE, min.coerceIn(0, 59))
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (!after(now)) add(Calendar.DAY_OF_YEAR, 7)
        }
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = buildAlarmPi(context, KIND_WEEKLY, REQ_WEEKLY)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, target.timeInMillis, pi)
            } else {
                am.set(AlarmManager.RTC_WAKEUP, target.timeInMillis, pi)
            }
        } catch (_: Exception) {}
    }

    fun scheduleMorningTop3(
        context: Context,
        enabled: Boolean,
        hour: Int = 8,
        minute: Int = 30,
        dayResetHour: Int = 4,
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(KEY_MORNING_ENABLED, enabled)
            .putInt(KEY_MORNING_HOUR, hour.coerceIn(0, 23))
            .putInt(KEY_MORNING_MIN, minute.coerceIn(0, 59))
            .putInt(KEY_RESET_HOUR, dayResetHour.coerceIn(0, 6))
            .apply()
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        if (!enabled) {
            am.cancel(buildAlarmPi(context, KIND_MORNING, REQ_MORNING))
            am.cancel(buildAlarmPi(context, KIND_MORNING, REQ_MORNING_WAKE_DELAY))
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIF_MORNING)
            return
        }
        ensureChannels(context)
        setDailyAlarm(context, KIND_MORNING, REQ_MORNING, hour, minute)
    }

    fun scheduleMorningAfterWake(context: Context, delayMins: Int = 20) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(KEY_MORNING_ENABLED, false)) return
        ensureChannels(context)
        val triggerAtMs = System.currentTimeMillis() + delayMins.coerceIn(5, 60) * 60_000L
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = buildAlarmPi(context, KIND_MORNING, REQ_MORNING_WAKE_DELAY)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            }
        } catch (_: Exception) {}
    }

    fun scheduleTaskReminder(
        context: Context,
        enabled: Boolean,
        hour: Int = 17,
        minute: Int = 0,
        dayResetHour: Int = 4,
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(KEY_TASKS_ENABLED, enabled)
            .putInt(KEY_TASKS_HOUR, hour.coerceIn(0, 23))
            .putInt(KEY_TASKS_MIN, minute.coerceIn(0, 59))
            .putInt(KEY_RESET_HOUR, dayResetHour.coerceIn(0, 6))
            .apply()
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        if (!enabled) {
            am.cancel(buildAlarmPi(context, KIND_TASK, REQ_TASK))
            am.cancel(buildAlarmPi(context, KIND_TASK, REQ_TASK_SNOOZE))
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIF_TASK)
            return
        }
        ensureChannels(context)
        setDailyAlarm(context, KIND_TASK, REQ_TASK, hour, minute)
    }

    fun snoozeTaskReminder1h(context: Context) {
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIF_TASK)
        val triggerAtMs = System.currentTimeMillis() + 60 * 60_000L
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = buildAlarmPi(context, KIND_TASK, REQ_TASK_SNOOZE)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            }
        } catch (_: Exception) {}
    }

    fun syncTodayContext(
        context: Context,
        isoDate: String,
        top3Title: String?,
        top3TaskId: String?,
        top3StartedOrDone: Boolean,
        dueTaskId: String?,
        dueTaskTitle: String?,
        dueTaskCount: Int,
        workoutLogged: Boolean,
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val editor = prefs.edit()
            .putString(KEY_MORNING_TOP3_TEXT, top3Title ?: "")
            .putString(KEY_MORNING_TOP3_TASK_ID, top3TaskId ?: "")
            .putString(KEY_TASK_DUE_DATE, isoDate)
            .putString(KEY_TASK_DUE_ID, dueTaskId ?: "")
            .putString(KEY_TASK_DUE_TITLE, dueTaskTitle ?: "")
            .putInt(KEY_TASK_DUE_COUNT, dueTaskCount.coerceAtLeast(0))

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (top3StartedOrDone) {
            editor.putString(KEY_MORNING_DONE_DATE, isoDate)
            nm.cancel(NOTIF_MORNING)
        }
        if (dueTaskCount <= 0) {
            nm.cancel(NOTIF_TASK)
        }
        if (workoutLogged) {
            editor.putString(KEY_WORKOUT_DONE_DATE, isoDate)
            nm.cancel(NOTIF_WORKOUT)
        }
        editor.apply()
    }

    fun markWorkoutLoggedToday(context: Context, isoDate: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_WORKOUT_DONE_DATE, isoDate).apply()
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(NOTIF_WORKOUT)
    }

    fun scheduleWorkoutRestTimer(context: Context, durationSec: Int) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = buildAlarmPi(context, KIND_REST, REQ_REST)
        am.cancel(pi)
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(NOTIF_REST)
        if (durationSec <= 0) return
        ensureChannels(context)
        val triggerAtMs = System.currentTimeMillis() + durationSec * 1000L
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
            } catch (_: Exception) {}
        }
    }

    fun scheduleWorkoutCue(
        context: Context,
        enabled: Boolean,
        hour: Int = 18,
        minute: Int = 0,
        dayResetHour: Int = 4,
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(KEY_WORKOUT_ENABLED, enabled)
            .putInt(KEY_WORKOUT_HOUR, hour.coerceIn(0, 23))
            .putInt(KEY_WORKOUT_MIN, minute.coerceIn(0, 59))
            .putInt(KEY_RESET_HOUR, dayResetHour.coerceIn(0, 6))
            .apply()
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        if (!enabled) {
            am.cancel(buildAlarmPi(context, KIND_WORKOUT, REQ_WORKOUT))
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIF_WORKOUT)
            return
        }
        ensureChannels(context)
        setDailyAlarm(context, KIND_WORKOUT, REQ_WORKOUT, hour, minute)
    }

    fun scheduleWeeklyReview(
        context: Context,
        enabled: Boolean,
        dayOfWeek: Int = Calendar.SUNDAY,
        hour: Int = 19,
        minute: Int = 0,
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(KEY_WEEKLY_ENABLED, enabled)
            .putInt(KEY_WEEKLY_DAY, dayOfWeek.coerceIn(Calendar.SUNDAY, Calendar.SATURDAY))
            .putInt(KEY_WEEKLY_HOUR, hour.coerceIn(0, 23))
            .putInt(KEY_WEEKLY_MIN, minute.coerceIn(0, 59))
            .apply()
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        if (!enabled) {
            am.cancel(buildAlarmPi(context, KIND_WEEKLY, REQ_WEEKLY))
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIF_WEEKLY)
            return
        }
        ensureChannels(context)
        setWeeklyAlarm(context, dayOfWeek, hour, minute)
    }

    fun markWeeklyReviewDone(context: Context, weekKey: String) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_WEEKLY_DONE_KEY, weekKey)
            .apply()
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIF_WEEKLY)
    }

    fun currentLogicalIsoDate(resetHour: Int): String {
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

    fun currentWeekKey(): String {
        val cal = Calendar.getInstance().apply {
            firstDayOfWeek = Calendar.MONDAY
            minimalDaysInFirstWeek = 4
        }
        val weekYear = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            cal.weekYear
        } else {
            cal.get(Calendar.YEAR)
        }
        return String.format(Locale.US, "%04d-W%02d", weekYear, cal.get(Calendar.WEEK_OF_YEAR))
    }

    fun cancelNotification(context: Context, id: Int) {
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(id)
    }
}

class DailyNudgesReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val kind = intent?.getStringExtra(DailyNudgesManager.EXTRA_KIND) ?: return
        val prefs = context.getSharedPreferences(DailyNudgesManager.PREFS_NAME, Context.MODE_PRIVATE)
        val resetHour = prefs.getInt(DailyNudgesManager.KEY_RESET_HOUR, 4)
        val todayIso = DailyNudgesManager.currentLogicalIsoDate(resetHour)
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

        DailyNudgesManager.ensureChannels(context)

        when (kind) {
            DailyNudgesManager.KIND_MORNING -> {
                if (!prefs.getBoolean(DailyNudgesManager.KEY_MORNING_ENABLED, false)) return
                DailyNudgesManager.scheduleMorningTop3(
                    context,
                    true,
                    prefs.getInt(DailyNudgesManager.KEY_MORNING_HOUR, 8),
                    prefs.getInt(DailyNudgesManager.KEY_MORNING_MIN, 30),
                    resetHour,
                )
                if (prefs.getString(DailyNudgesManager.KEY_MORNING_DONE_DATE, null) == todayIso) return
                if (prefs.getString(DailyNudgesManager.KEY_MORNING_NOTIFIED_DATE, null) == todayIso) return
                prefs.edit().putString(DailyNudgesManager.KEY_MORNING_NOTIFIED_DATE, todayIso).apply()

                val top3Title = prefs.getString(DailyNudgesManager.KEY_MORNING_TOP3_TEXT, "") ?: ""
                val top3TaskId = prefs.getString(DailyNudgesManager.KEY_MORNING_TOP3_TASK_ID, "") ?: ""
                val body = if (top3Title.isNotBlank()) top3Title else "Pick your Top 3 and launch your first deep work block."

                val focusIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra(FocusDriftReceiver.EXTRA_OPEN_FOCUS_ZEN, true)
                    if (top3TaskId.isNotEmpty()) putExtra(DailyNudgesManager.EXTRA_FOCUS_TASK_ID, top3TaskId)
                    if (top3Title.isNotEmpty()) putExtra(DailyNudgesManager.EXTRA_FOCUS_TASK_TITLE, top3Title)
                }
                val focusPi = PendingIntent.getActivity(context, DailyNudgesManager.NOTIF_MORNING, focusIntent, piFlags)

                val voiceIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra(FocusDriftReceiver.EXTRA_OPEN_VOICE_RITUAL, "morning_brief")
                }
                val voicePi = PendingIntent.getActivity(context, DailyNudgesManager.NOTIF_MORNING + 10, voiceIntent, piFlags)

                val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    Notification.Builder(context, DailyNudgesManager.CH_MORNING)
                } else {
                    @Suppress("DEPRECATION") Notification.Builder(context)
                }
                @Suppress("DEPRECATION")
                val notif = builder
                    .setSmallIcon(R.drawable.ic_sleep_moon)
                    .setContentTitle("Morning Top 3 ready")
                    .setContentText(body)
                    .setAutoCancel(true)
                    .setContentIntent(focusPi)
                    .addAction(0, "Start 25m Focus", focusPi)
                    .addAction(0, "Voice Brief", voicePi)
                    .build()
                try { nm.notify(DailyNudgesManager.NOTIF_MORNING, notif) } catch (_: SecurityException) {}
            }

            DailyNudgesManager.KIND_TASK -> {
                if (!prefs.getBoolean(DailyNudgesManager.KEY_TASKS_ENABLED, false)) return
                DailyNudgesManager.scheduleTaskReminder(
                    context,
                    true,
                    prefs.getInt(DailyNudgesManager.KEY_TASKS_HOUR, 17),
                    prefs.getInt(DailyNudgesManager.KEY_TASKS_MIN, 0),
                    resetHour,
                )
                val count = prefs.getInt(DailyNudgesManager.KEY_TASK_DUE_COUNT, 0)
                val taskDate = prefs.getString(DailyNudgesManager.KEY_TASK_DUE_DATE, null)
                if (count <= 0 || taskDate != todayIso) return
                val taskId = prefs.getString(DailyNudgesManager.KEY_TASK_DUE_ID, "") ?: ""
                val title = prefs.getString(DailyNudgesManager.KEY_TASK_DUE_TITLE, "") ?: "Scheduled task"
                val contentTitle = if (count > 1) "$count tasks due today" else "Task due today"

                val startIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra(FocusDriftReceiver.EXTRA_OPEN_FOCUS_ZEN, true)
                    if (taskId.isNotEmpty()) putExtra(DailyNudgesManager.EXTRA_FOCUS_TASK_ID, taskId)
                    putExtra(DailyNudgesManager.EXTRA_FOCUS_TASK_TITLE, title)
                }
                val startPi = PendingIntent.getActivity(context, DailyNudgesManager.NOTIF_TASK, startIntent, piFlags)

                val doneIntent = Intent(context, NotificationActionReceiver::class.java).apply {
                    action = DailyNudgesManager.ACTION_TASK_MARK_DONE
                }
                val donePi = PendingIntent.getBroadcast(context, DailyNudgesManager.NOTIF_TASK + 10, doneIntent, piFlags)

                val snoozeIntent = Intent(context, NotificationActionReceiver::class.java).apply {
                    action = DailyNudgesManager.ACTION_TASK_SNOOZE_1H
                }
                val snoozePi = PendingIntent.getBroadcast(context, DailyNudgesManager.NOTIF_TASK + 11, snoozeIntent, piFlags)

                val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    Notification.Builder(context, DailyNudgesManager.CH_TASKS)
                } else {
                    @Suppress("DEPRECATION") Notification.Builder(context)
                }
                @Suppress("DEPRECATION")
                val notif = builder
                    .setSmallIcon(R.drawable.ic_sleep_moon)
                    .setContentTitle(contentTitle)
                    .setContentText(title)
                    .setAutoCancel(true)
                    .setContentIntent(startPi)
                    .addAction(0, "Start Focus", startPi)
                    .addAction(0, "Mark Done", donePi)
                    .addAction(0, "Snooze 1h", snoozePi)
                    .build()
                try { nm.notify(DailyNudgesManager.NOTIF_TASK, notif) } catch (_: SecurityException) {}
            }

            DailyNudgesManager.KIND_REST -> {
                val openIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra(DailyNudgesManager.EXTRA_OPEN_WORKOUT, true)
                }
                val openPi = PendingIntent.getActivity(context, DailyNudgesManager.NOTIF_REST, openIntent, piFlags)

                val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    Notification.Builder(context, DailyNudgesManager.CH_REST)
                } else {
                    @Suppress("DEPRECATION") Notification.Builder(context)
                }
                val notif = builder
                    .setSmallIcon(R.drawable.ic_sleep_moon)
                    .setContentTitle("Rest done — Next set ready")
                    .setContentText("Tap to jump back into your active workout.")
                    .setAutoCancel(true)
                    .setContentIntent(openPi)
                    .setCategory(Notification.CATEGORY_ALARM)
                    .build()
                try { nm.notify(DailyNudgesManager.NOTIF_REST, notif) } catch (_: SecurityException) {}
            }

            DailyNudgesManager.KIND_WORKOUT -> {
                if (!prefs.getBoolean(DailyNudgesManager.KEY_WORKOUT_ENABLED, false)) return
                DailyNudgesManager.scheduleWorkoutCue(
                    context,
                    true,
                    prefs.getInt(DailyNudgesManager.KEY_WORKOUT_HOUR, 18),
                    prefs.getInt(DailyNudgesManager.KEY_WORKOUT_MIN, 0),
                    resetHour,
                )
                if (prefs.getString(DailyNudgesManager.KEY_WORKOUT_DONE_DATE, null) == todayIso) return
                if (prefs.getString(DailyNudgesManager.KEY_WORKOUT_NOTIFIED_DATE, null) == todayIso) return
                prefs.edit().putString(DailyNudgesManager.KEY_WORKOUT_NOTIFIED_DATE, todayIso).apply()

                val openIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra(DailyNudgesManager.EXTRA_OPEN_WORKOUT, true)
                }
                val openPi = PendingIntent.getActivity(context, DailyNudgesManager.NOTIF_WORKOUT, openIntent, piFlags)

                val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    Notification.Builder(context, DailyNudgesManager.CH_WORKOUT)
                } else {
                    @Suppress("DEPRECATION") Notification.Builder(context)
                }
                val notif = builder
                    .setSmallIcon(R.drawable.ic_sleep_moon)
                    .setContentTitle("Training window open")
                    .setContentText("No workout logged yet today. Tap to start a session.")
                    .setAutoCancel(true)
                    .setContentIntent(openPi)
                    .build()
                try { nm.notify(DailyNudgesManager.NOTIF_WORKOUT, notif) } catch (_: SecurityException) {}
            }

            DailyNudgesManager.KIND_WEEKLY -> {
                if (!prefs.getBoolean(DailyNudgesManager.KEY_WEEKLY_ENABLED, false)) return
                DailyNudgesManager.scheduleWeeklyReview(
                    context,
                    true,
                    prefs.getInt(DailyNudgesManager.KEY_WEEKLY_DAY, Calendar.SUNDAY),
                    prefs.getInt(DailyNudgesManager.KEY_WEEKLY_HOUR, 19),
                    prefs.getInt(DailyNudgesManager.KEY_WEEKLY_MIN, 0),
                )
                val weekKey = DailyNudgesManager.currentWeekKey()
                if (prefs.getString(DailyNudgesManager.KEY_WEEKLY_DONE_KEY, null) == weekKey) return
                if (prefs.getString(DailyNudgesManager.KEY_WEEKLY_NOTIFIED_KEY, null) == weekKey) return
                prefs.edit().putString(DailyNudgesManager.KEY_WEEKLY_NOTIFIED_KEY, weekKey).apply()

                val openIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra(DailyNudgesManager.EXTRA_OPEN_WEEKLY, true)
                }
                val openPi = PendingIntent.getActivity(context, DailyNudgesManager.NOTIF_WEEKLY, openIntent, piFlags)

                val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    Notification.Builder(context, DailyNudgesManager.CH_WEEKLY)
                } else {
                    @Suppress("DEPRECATION") Notification.Builder(context)
                }
                val notif = builder
                    .setSmallIcon(R.drawable.ic_sleep_moon)
                    .setContentTitle("Weekly Review open")
                    .setContentText("Close this week's wins, prune stuck tasks, and set next week's targets.")
                    .setAutoCancel(true)
                    .setContentIntent(openPi)
                    .build()
                try { nm.notify(DailyNudgesManager.NOTIF_WEEKLY, notif) } catch (_: SecurityException) {}
            }
        }
    }
}
