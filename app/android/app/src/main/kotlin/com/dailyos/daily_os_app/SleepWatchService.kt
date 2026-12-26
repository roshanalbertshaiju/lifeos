package com.dailyos.daily_os_app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Lightweight overnight foreground service that listens for ACTION_USER_PRESENT
 * (device unlock / morning phone pickup) once the user marks "Going to Sleep".
 *
 * When the user unlocks their phone after at least [minSleepMins] (default 3h),
 * it records the exact pickup timestamp, posts a high-priority "Good morning"
 * check-in notification, and cleanly stops itself.
 */
class SleepWatchService : Service() {

    companion object {
        const val PREFS_NAME = "daily_os_sleep_watch"
        const val KEY_ACTIVE = "active"
        const val KEY_BEDTIME_EPOCH_MS = "bedtime_epoch_ms"
        const val KEY_BEDTIME_ISO = "bedtime_iso"
        const val KEY_BEDTIME_LABEL = "bedtime_label"
        const val KEY_TARGET_DATE = "target_date"
        const val KEY_MIN_SLEEP_MINS = "min_sleep_mins"
        const val KEY_DETECTED_WAKE_MS = "detected_wake_ms"
        const val KEY_PENDING_OPEN = "pending_open"

        const val CHANNEL_ONGOING_ID = "daily_os_sleep_ongoing"
        const val CHANNEL_WAKE_ID = "daily_os_sleep_wake"
        const val NOTIF_ONGOING_ID = 4101
        const val NOTIF_WAKE_ID = 4102

        const val EXTRA_OPEN_WAKE_CHECKIN = "com.dailyos.EXTRA_OPEN_WAKE_CHECKIN"
        const val EXTRA_DETECTED_WAKE_MS = "com.dailyos.EXTRA_DETECTED_WAKE_MS"

        fun ensureChannels(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

            val ongoing = NotificationChannel(
                CHANNEL_ONGOING_ID,
                "Sleep Mode",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "Quiet status while tracking bedtime until morning pickup"
                setShowBadge(false)
                enableVibration(false)
                setSound(null, null)
            }

            val wake = NotificationChannel(
                CHANNEL_WAKE_ID,
                "Morning Sleep Check-in",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "Asks how your sleep was when you pick up your phone in the morning"
                setShowBadge(true)
            }

            nm.createNotificationChannel(ongoing)
            nm.createNotificationChannel(wake)
        }

        fun cancelAllNotifications(context: Context) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(NOTIF_ONGOING_ID)
            nm.cancel(NOTIF_WAKE_ID)
        }

        fun cancelWakeNotification(context: Context) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(NOTIF_WAKE_ID)
        }

        fun clearPrefs(context: Context) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .clear()
                .apply()
        }
    }

    private var unlockReceiverRegistered = false

    private val unlockReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != Intent.ACTION_USER_PRESENT) return
            handleDeviceUnlock()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannels(this)
        registerUnlockReceiver()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureChannels(this)
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val isActive = prefs.getBoolean(KEY_ACTIVE, false)
        val bedtimeLabel = prefs.getString(KEY_BEDTIME_LABEL, null) ?: "bedtime"
        val notification = buildOngoingNotification(bedtimeLabel)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIF_ONGOING_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
                )
            } else {
                startForeground(NOTIF_ONGOING_ID, notification)
            }
        } catch (_: Exception) {
            // If foreground promotion fails on restricted OEM states, prefs still remain valid
            // so the in-app morning check-in triggers automatically when Daily OS opens.
        }

        if (!isActive) {
            stopSelf()
            return START_NOT_STICKY
        }

        registerUnlockReceiver()
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        unregisterUnlockReceiver()
        super.onDestroy()
    }

    private fun registerUnlockReceiver() {
        if (unlockReceiverRegistered) return
        try {
            val filter = IntentFilter(Intent.ACTION_USER_PRESENT)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(unlockReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                registerReceiver(unlockReceiver, filter)
            }
            unlockReceiverRegistered = true
        } catch (_: Exception) {
            // Ignore registration errors
        }
    }

    private fun unregisterUnlockReceiver() {
        if (!unlockReceiverRegistered) return
        try {
            unregisterReceiver(unlockReceiver)
        } catch (_: Exception) {
            // Ignore
        } finally {
            unlockReceiverRegistered = false
        }
    }

    private fun handleDeviceUnlock() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(KEY_ACTIVE, false)) {
            stopSelf()
            return
        }

        val bedtimeEpochMs = prefs.getLong(KEY_BEDTIME_EPOCH_MS, 0L)
        val minSleepMins = prefs.getInt(KEY_MIN_SLEEP_MINS, 180)
        val existingWakeMs = prefs.getLong(KEY_DETECTED_WAKE_MS, 0L)
        if (bedtimeEpochMs <= 0L || existingWakeMs > 0L) return

        val nowMs = System.currentTimeMillis()
        val elapsedMins = (nowMs - bedtimeEpochMs) / 60_000L
        if (elapsedMins < minSleepMins) {
            // Brief late-night phone check shortly after marking bedtime — stay quiet!
            return
        }

        prefs.edit()
            .putLong(KEY_DETECTED_WAKE_MS, nowMs)
            .apply()

        val bedtimeLabel = prefs.getString(KEY_BEDTIME_LABEL, "--:--") ?: "--:--"
        showMorningCheckinNotification(bedtimeLabel, elapsedMins, nowMs)
        DailyNudgesManager.scheduleMorningAfterWake(this, delayMins = 20)

        // Hand off from ongoing sleep mode to the morning check-in notification
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Exception) {
            // Ignore
        }
        stopSelf()
    }

    private fun buildLaunchIntent(detectedWakeMs: Long): PendingIntent {
        val intent = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_MAIN
            addCategory(Intent.CATEGORY_LAUNCHER)
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK
            putExtra(EXTRA_OPEN_WAKE_CHECKIN, true)
            if (detectedWakeMs > 0L) {
                putExtra(EXTRA_DETECTED_WAKE_MS, detectedWakeMs)
            }
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        return PendingIntent.getActivity(this, 4100, intent, flags)
    }

    private fun buildOngoingNotification(bedtimeLabel: String): Notification {
        val tapIntent = buildLaunchIntent(0L)
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ONGOING_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        builder
            .setSmallIcon(R.drawable.ic_sleep_moon)
            .setContentTitle("Sleeping since $bedtimeLabel")
            .setContentText("Tap when you wake up to log your sleep")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(tapIntent)
            .setCategory(Notification.CATEGORY_STATUS)

        @Suppress("DEPRECATION")
        builder.addAction(0, "I'm Awake", tapIntent)

        return builder.build()
    }

    private fun showMorningCheckinNotification(
        bedtimeLabel: String,
        elapsedMins: Long,
        detectedWakeMs: Long,
    ) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val h = elapsedMins / 60L
        val m = elapsedMins % 60L
        val durLabel = "${h}h ${m.toString().padStart(2, '0')}m"

        val tapIntent = buildLaunchIntent(detectedWakeMs)
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_WAKE_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val voiceBriefIntent = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_MAIN
            addCategory(Intent.CATEGORY_LAUNCHER)
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK
            putExtra(FocusDriftReceiver.EXTRA_OPEN_VOICE_RITUAL, "morning_brief")
        }
        val voicePiFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val voiceBriefPi = PendingIntent.getActivity(this, 4103, voiceBriefIntent, voicePiFlags)

        @Suppress("DEPRECATION")
        builder
            .setSmallIcon(R.drawable.ic_sleep_moon)
            .setContentTitle("Good morning — How was your sleep?")
            .setContentText("Slept since $bedtimeLabel (~$durLabel). Tap to log wake time & quality.")
            .setAutoCancel(true)
            .setContentIntent(tapIntent)
            .addAction(0, "Voice Brief", voiceBriefPi)
            .setCategory(Notification.CATEGORY_REMINDER)

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            @Suppress("DEPRECATION")
            builder.setPriority(Notification.PRIORITY_HIGH)
        }

        try {
            nm.notify(NOTIF_WAKE_ID, builder.build())
        } catch (_: SecurityException) {
            // POST_NOTIFICATIONS denied or revoked
        }
    }
}
