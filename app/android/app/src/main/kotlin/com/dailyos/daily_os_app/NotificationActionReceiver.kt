package com.dailyos.daily_os_app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.Calendar
import java.util.Locale

/**
 * Handles direct notification shade action buttons (no forced UI launch):
 * - Start Sleep Watch right from Bedtime Wind-down cue
 * - Focus Timer Pause/Resume, Finish & Log, Log & Done, +5m Break, Keep Going
 * - Task Mark Done / Snooze 1h
 */
class NotificationActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        when (action) {
            BedtimeCueReceiver.ACTION_START_SLEEP_WATCH -> {
                BedtimeCueReceiver.cancelNotification(context)
                val now = Calendar.getInstance()
                val nowMs = now.timeInMillis
                val label = String.format(Locale.US, "%02d:%02d", now.get(Calendar.HOUR_OF_DAY), now.get(Calendar.MINUTE))

                // Match Dart DailyOsDate.sleepTargetDate: evening (hour >= 12) targets tomorrow, post-midnight targets today
                val targetCal = (now.clone() as Calendar).apply {
                    if (get(Calendar.HOUR_OF_DAY) >= 12) {
                        add(Calendar.DAY_OF_YEAR, 1)
                    }
                }
                val targetDate = String.format(
                    Locale.US,
                    "%04d-%02d-%02d",
                    targetCal.get(Calendar.YEAR),
                    targetCal.get(Calendar.MONTH) + 1,
                    targetCal.get(Calendar.DAY_OF_MONTH),
                )
                val wallUtcIso = String.format(
                    Locale.US,
                    "%04d-%02d-%02dT%02d:%02d:00.000Z",
                    now.get(Calendar.YEAR),
                    now.get(Calendar.MONTH) + 1,
                    now.get(Calendar.DAY_OF_MONTH),
                    now.get(Calendar.HOUR_OF_DAY),
                    now.get(Calendar.MINUTE),
                )

                val sleepPrefs = context.getSharedPreferences(SleepWatchService.PREFS_NAME, Context.MODE_PRIVATE)
                sleepPrefs.edit()
                    .putBoolean(SleepWatchService.KEY_ACTIVE, true)
                    .putLong(SleepWatchService.KEY_BEDTIME_EPOCH_MS, nowMs)
                    .putString(SleepWatchService.KEY_BEDTIME_ISO, wallUtcIso)
                    .putString(SleepWatchService.KEY_BEDTIME_LABEL, label)
                    .putString(SleepWatchService.KEY_TARGET_DATE, targetDate)
                    .putInt(SleepWatchService.KEY_MIN_SLEEP_MINS, 180)
                    .putLong(SleepWatchService.KEY_DETECTED_WAKE_MS, 0L)
                    .putBoolean(SleepWatchService.KEY_PENDING_OPEN, false)
                    .apply()

                val cuePrefs = context.getSharedPreferences(BedtimeCueReceiver.PREFS_NAME, Context.MODE_PRIVATE)
                cuePrefs.edit()
                    .putLong(BedtimeCueReceiver.KEY_PENDING_STARTED_FROM_NOTIF_MS, nowMs)
                    .putString(BedtimeCueReceiver.KEY_PENDING_STARTED_TARGET_DATE, targetDate)
                    .putString(BedtimeCueReceiver.KEY_PENDING_STARTED_ISO, wallUtcIso)
                    .apply()

                SleepWatchService.ensureChannels(context)
                try {
                    val si = Intent(context, SleepWatchService::class.java)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        context.startForegroundService(si)
                    } else {
                        context.startService(si)
                    }
                } catch (_: Exception) {
                    // Graceful fallback
                }
                val delivered = MainActivity.dispatchLiveSignal("onSleepWatchStartedFromNotif", mapOf(
                    "bedtimeEpochMs" to nowMs,
                    "bedtimeIso" to wallUtcIso,
                    "targetDate" to targetDate,
                ))
                if (delivered) {
                    cuePrefs.edit()
                        .remove(BedtimeCueReceiver.KEY_PENDING_STARTED_FROM_NOTIF_MS)
                        .remove(BedtimeCueReceiver.KEY_PENDING_STARTED_TARGET_DATE)
                        .remove(BedtimeCueReceiver.KEY_PENDING_STARTED_ISO)
                        .apply()
                }
            }

            FocusTimerNotifier.ACTION_PAUSE_RESUME -> {
                queueAndDispatchFocusAction(context, "toggle_pause")
            }

            FocusTimerNotifier.ACTION_FINISH_LOG -> {
                FocusTimerNotifier.cancelAll(context)
                queueAndDispatchFocusAction(context, "finish_log")
            }

            FocusTimerNotifier.ACTION_LOG_AND_DONE -> {
                FocusTimerNotifier.cancelAll(context)
                queueAndDispatchFocusAction(context, "log_and_done")
            }

            FocusTimerNotifier.ACTION_BREAK_5M -> {
                FocusTimerNotifier.cancelAll(context)
                queueAndDispatchFocusAction(context, "break_5m")
            }

            FocusTimerNotifier.ACTION_KEEP_GOING -> {
                FocusTimerNotifier.cancelAll(context)
                queueAndDispatchFocusAction(context, "keep_going")
            }

            DailyNudgesManager.ACTION_TASK_MARK_DONE -> {
                DailyNudgesManager.cancelNotification(context, DailyNudgesManager.NOTIF_TASK)
                val prefs = context.getSharedPreferences(DailyNudgesManager.PREFS_NAME, Context.MODE_PRIVATE)
                val taskId = prefs.getString(DailyNudgesManager.KEY_TASK_DUE_ID, "") ?: ""
                if (taskId.isNotEmpty()) {
                    val dispatched = MainActivity.dispatchLiveSignal("onTaskMarkDoneFromNotif", taskId)
                    if (!dispatched) {
                        prefs.edit().putString(DailyNudgesManager.KEY_PENDING_DONE_TASK_ID, taskId).apply()
                    }
                }
            }

            DailyNudgesManager.ACTION_TASK_SNOOZE_1H -> {
                DailyNudgesManager.snoozeTaskReminder1h(context)
            }
        }
    }

    private fun queueAndDispatchFocusAction(context: Context, action: String) {
        val dispatched = MainActivity.dispatchLiveSignal("onFocusNotificationAction", action)
        if (!dispatched) {
            context.getSharedPreferences(FocusTimerNotifier.PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(FocusTimerNotifier.KEY_PENDING_ACTION, action)
                .apply()
        }
    }
}
