package com.dailyos.daily_os_app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {

    companion object {
        private const val SLEEP_CHANNEL = "com.dailyos.daily_os_app/sleep_watch"
        private const val REQ_POST_NOTIFICATIONS = 4109
    }

    private var sleepChannel: MethodChannel? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        captureWakeIntent(intent, notifyFlutter = false)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureWakeIntent(intent, notifyFlutter = true)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        sleepChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SLEEP_CHANNEL).apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "startSleepWatch" -> {
                        val bedtimeEpochMs = (call.argument<Number>("bedtimeEpochMs"))?.toLong()
                            ?: System.currentTimeMillis()
                        val bedtimeIso = call.argument<String>("bedtimeIso") ?: ""
                        val bedtimeLabel = call.argument<String>("bedtimeLabel") ?: "--:--"
                        val targetDate = call.argument<String>("targetDate") ?: ""
                        val minSleepMins = (call.argument<Number>("minSleepMins"))?.toInt() ?: 180

                        startSleepWatch(
                            bedtimeEpochMs = bedtimeEpochMs,
                            bedtimeIso = bedtimeIso,
                            bedtimeLabel = bedtimeLabel,
                            targetDate = targetDate,
                            minSleepMins = minSleepMins,
                        )
                        result.success(true)
                    }

                    "stopSleepWatch" -> {
                        stopSleepWatch()
                        result.success(true)
                    }

                    "dismissWakeNotification" -> {
                        SleepWatchService.cancelWakeNotification(this@MainActivity)
                        result.success(true)
                    }

                    "getPendingWakeState" -> {
                        val consumeOpenFlag = call.argument<Boolean>("consumeOpenFlag") ?: false
                        result.success(readPendingWakeState(consumeOpenFlag))
                    }

                    else -> result.notImplemented()
                }
            }
        }
    }

    private fun startSleepWatch(
        bedtimeEpochMs: Long,
        bedtimeIso: String,
        bedtimeLabel: String,
        targetDate: String,
        minSleepMins: Int,
    ) {
        val prefs = getSharedPreferences(SleepWatchService.PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(SleepWatchService.KEY_ACTIVE, true)
            .putLong(SleepWatchService.KEY_BEDTIME_EPOCH_MS, bedtimeEpochMs)
            .putString(SleepWatchService.KEY_BEDTIME_ISO, bedtimeIso)
            .putString(SleepWatchService.KEY_BEDTIME_LABEL, bedtimeLabel)
            .putString(SleepWatchService.KEY_TARGET_DATE, targetDate)
            .putInt(SleepWatchService.KEY_MIN_SLEEP_MINS, minSleepMins)
            .putLong(SleepWatchService.KEY_DETECTED_WAKE_MS, 0L)
            .putBoolean(SleepWatchService.KEY_PENDING_OPEN, false)
            .apply()

        SleepWatchService.ensureChannels(this)
        SleepWatchService.cancelWakeNotification(this)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_POST_NOTIFICATIONS)
        }

        launchSleepService()
    }

    private fun launchSleepService() {
        val serviceIntent = Intent(this, SleepWatchService::class.java)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent)
            } else {
                startService(serviceIntent)
            }
        } catch (_: Exception) {
            // Gracefully fall back to in-app morning check-in if foreground start is blocked.
        }
    }

    private fun stopSleepWatch() {
        try {
            stopService(Intent(this, SleepWatchService::class.java))
        } catch (_: Exception) {
            // Ignore
        }
        SleepWatchService.clearPrefs(this)
        SleepWatchService.cancelAllNotifications(this)
    }

    private fun captureWakeIntent(intent: Intent?, notifyFlutter: Boolean) {
        if (intent == null) return
        val openCheckin = intent.getBooleanExtra(SleepWatchService.EXTRA_OPEN_WAKE_CHECKIN, false)
        if (!openCheckin) return

        val detectedWakeMs = intent.getLongExtra(SleepWatchService.EXTRA_DETECTED_WAKE_MS, 0L)
        val prefs = getSharedPreferences(SleepWatchService.PREFS_NAME, Context.MODE_PRIVATE)
        val editor = prefs.edit().putBoolean(SleepWatchService.KEY_PENDING_OPEN, true)
        if (detectedWakeMs > 0L) {
            editor.putLong(SleepWatchService.KEY_DETECTED_WAKE_MS, detectedWakeMs)
        }
        editor.apply()

        intent.removeExtra(SleepWatchService.EXTRA_OPEN_WAKE_CHECKIN)

        if (notifyFlutter) {
            val state = readPendingWakeState(consumeOpenFlag = true)
            sleepChannel?.invokeMethod("onWakeNotificationTapped", state)
        }
    }

    private fun readPendingWakeState(consumeOpenFlag: Boolean): Map<String, Any?> {
        val prefs = getSharedPreferences(SleepWatchService.PREFS_NAME, Context.MODE_PRIVATE)
        val active = prefs.getBoolean(SleepWatchService.KEY_ACTIVE, false)
        val bedtimeEpochMs = prefs.getLong(SleepWatchService.KEY_BEDTIME_EPOCH_MS, 0L)
        val bedtimeIso = prefs.getString(SleepWatchService.KEY_BEDTIME_ISO, null)
        val targetDate = prefs.getString(SleepWatchService.KEY_TARGET_DATE, null)
        val detectedWakeMs = prefs.getLong(SleepWatchService.KEY_DETECTED_WAKE_MS, 0L)
        val openWakeCheckin = prefs.getBoolean(SleepWatchService.KEY_PENDING_OPEN, false)

        if (consumeOpenFlag && openWakeCheckin) {
            prefs.edit().putBoolean(SleepWatchService.KEY_PENDING_OPEN, false).apply()
        }

        return mapOf(
            "active" to active,
            "bedtimeEpochMs" to if (bedtimeEpochMs > 0L) bedtimeEpochMs else null,
            "bedtimeIso" to bedtimeIso,
            "targetDate" to targetDate,
            "detectedWakeEpochMs" to if (detectedWakeMs > 0L) detectedWakeMs else null,
            "openWakeCheckin" to openWakeCheckin,
        )
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_POST_NOTIFICATIONS &&
            grantResults.isNotEmpty() &&
            grantResults[0] == PackageManager.PERMISSION_GRANTED
        ) {
            val prefs = getSharedPreferences(SleepWatchService.PREFS_NAME, Context.MODE_PRIVATE)
            if (prefs.getBoolean(SleepWatchService.KEY_ACTIVE, false)) {
                launchSleepService()
            }
        }
    }
}
