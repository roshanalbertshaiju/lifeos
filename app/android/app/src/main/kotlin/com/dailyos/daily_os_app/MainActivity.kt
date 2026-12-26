package com.dailyos.daily_os_app

import android.Manifest
import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.provider.Settings
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.util.Calendar

class MainActivity : FlutterActivity() {

    companion object {
        private const val SLEEP_CHANNEL = "com.dailyos.daily_os_app/sleep_watch"
        private const val SIGNALS_CHANNEL = "com.dailyos.daily_os_app/device_signals"
        private const val LIVE_AUDIO_CHANNEL = "com.dailyos.daily_os_app/live_audio"
        private const val LIVE_AUDIO_EVENTS = "com.dailyos.daily_os_app/live_audio_events"
        private const val REQ_POST_NOTIFICATIONS = 4109
        private const val REQ_RECORD_AUDIO = 4110

        @Volatile
        private var liveSignalsChannel: MethodChannel? = null

        fun dispatchLiveSignal(method: String, arguments: Any? = true): Boolean {
            val ch = liveSignalsChannel ?: return false
            return try {
                ch.invokeMethod(method, arguments)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    private var sleepChannel: MethodChannel? = null
    private var signalsChannel: MethodChannel? = null
    private var liveAudioChannel: MethodChannel? = null
    private var liveAudioEvents: EventChannel? = null
    private var liveAudioEngineInstance: LiveAudioEngine? = null
    private val liveAudioEngine: LiveAudioEngine
        get() = liveAudioEngineInstance ?: LiveAudioEngine(applicationContext).also {
            liveAudioEngineInstance = it
        }
    private var pendingAudioPermResult: MethodChannel.Result? = null
    private var notifPermissionPrompted = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        captureWakeIntent(intent, notifyFlutter = false)
        captureShutdownIntent(intent, notifyFlutter = false)
        captureProactiveIntents(intent, notifyFlutter = false)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureWakeIntent(intent, notifyFlutter = true)
        captureShutdownIntent(intent, notifyFlutter = true)
        captureProactiveIntents(intent, notifyFlutter = true)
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

        signalsChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SIGNALS_CHANNEL).apply {
            liveSignalsChannel = this
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "hasUsageAccess" -> result.success(hasUsageStatsAccess())

                    "openUsageAccessSettings" -> {
                        try {
                            val i = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                                flags = Intent.FLAG_ACTIVITY_NEW_TASK
                            }
                            startActivity(i)
                            result.success(true)
                        } catch (_: Exception) {
                            result.success(false)
                        }
                    }

                    "getTodayScreenTimeMins" -> {
                        val resetHour = (call.argument<Number>("dayResetHour"))?.toInt() ?: 4
                        result.success(queryTodayScreenTimeMins(resetHour))
                    }

                    "scheduleShutdownReminder" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        val hour = (call.argument<Number>("hour"))?.toInt() ?: 21
                        val minute = (call.argument<Number>("minute"))?.toInt() ?: 30
                        val resetHour = (call.argument<Number>("dayResetHour"))?.toInt() ?: 4
                        if (enabled &&
                            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                        ) {
                            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_POST_NOTIFICATIONS)
                        }
                        ShutdownReminderReceiver.schedule(
                            context = this@MainActivity,
                            enabled = enabled,
                            hour = hour,
                            minute = minute,
                            dayResetHour = resetHour,
                        )
                        result.success(true)
                    }

                    "markShutdownSealed" -> {
                        val date = call.argument<String>("date") ?: ""
                        if (date.isNotEmpty()) {
                            ShutdownReminderReceiver.markSealedDate(this@MainActivity, date)
                        }
                        result.success(true)
                    }

                    "consumePendingOpenShutdown" -> {
                        val prefs = getSharedPreferences(ShutdownReminderReceiver.PREFS_NAME, Context.MODE_PRIVATE)
                        val pending = prefs.getBoolean(ShutdownReminderReceiver.KEY_PENDING_OPEN, false)
                        if (pending) {
                            prefs.edit().putBoolean(ShutdownReminderReceiver.KEY_PENDING_OPEN, false).apply()
                        }
                        result.success(pending)
                    }

                    "scheduleFocusDriftReminder" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        val hour = (call.argument<Number>("hour"))?.toInt() ?: 15
                        val minute = (call.argument<Number>("minute"))?.toInt() ?: 0
                        val limitMins = (call.argument<Number>("limitMins"))?.toInt() ?: 120
                        val resetHour = (call.argument<Number>("dayResetHour"))?.toInt() ?: 4
                        val lateNightEnabled = call.argument<Boolean>("lateNightEnabled") ?: false
                        val lateNightHour = (call.argument<Number>("lateNightHour"))?.toInt() ?: 22
                        val lateNightMinute = (call.argument<Number>("lateNightMinute"))?.toInt() ?: 30
                        if (enabled || lateNightEnabled) requestNotifPermissionIfNeeded()
                        FocusDriftReceiver.schedule(
                            context = this@MainActivity,
                            enabled = enabled,
                            hour = hour,
                            minute = minute,
                            limitMins = limitMins,
                            dayResetHour = resetHour,
                            lateNightEnabled = lateNightEnabled,
                            lateNightHour = lateNightHour,
                            lateNightMinute = lateNightMinute,
                        )
                        result.success(true)
                    }

                    "scheduleBedtimeCue" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        val bedtimeHour = (call.argument<Number>("bedtimeHour"))?.toInt() ?: 23
                        val bedtimeMinute = (call.argument<Number>("bedtimeMinute"))?.toInt() ?: 0
                        val leadMins = (call.argument<Number>("leadMins"))?.toInt() ?: 30
                        val resetHour = (call.argument<Number>("dayResetHour"))?.toInt() ?: 4
                        if (enabled) requestNotifPermissionIfNeeded()
                        BedtimeCueReceiver.schedule(
                            context = this@MainActivity,
                            enabled = enabled,
                            bedtimeHour = bedtimeHour,
                            bedtimeMinute = bedtimeMinute,
                            leadMins = leadMins,
                            dayResetHour = resetHour,
                        )
                        result.success(true)
                    }

                    "updateFocusTimerNotification" -> {
                        val active = call.argument<Boolean>("active") ?: false
                        if (active) requestNotifPermissionIfNeeded()
                        FocusTimerNotifier.update(
                            context = this@MainActivity,
                            active = active,
                            running = call.argument<Boolean>("running") ?: false,
                            mode = call.argument<String>("mode") ?: "pomodoro",
                            label = call.argument<String>("label") ?: "Deep Work",
                            taskId = call.argument<String>("taskId"),
                            targetSec = (call.argument<Number>("targetSec"))?.toInt() ?: 1500,
                            elapsedSec = (call.argument<Number>("elapsedSec"))?.toInt() ?: 0,
                        )
                        result.success(true)
                    }

                    "consumePendingFocusAction" -> {
                        val prefs = getSharedPreferences(FocusTimerNotifier.PREFS_NAME, Context.MODE_PRIVATE)
                        val action = prefs.getString(FocusTimerNotifier.KEY_PENDING_ACTION, null)
                        if (action != null) {
                            prefs.edit().remove(FocusTimerNotifier.KEY_PENDING_ACTION).apply()
                        }
                        result.success(action)
                    }

                    "scheduleMorningTop3" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        if (enabled) requestNotifPermissionIfNeeded()
                        DailyNudgesManager.scheduleMorningTop3(
                            context = this@MainActivity,
                            enabled = enabled,
                            hour = (call.argument<Number>("hour"))?.toInt() ?: 8,
                            minute = (call.argument<Number>("minute"))?.toInt() ?: 30,
                            dayResetHour = (call.argument<Number>("dayResetHour"))?.toInt() ?: 4,
                        )
                        result.success(true)
                    }

                    "scheduleTaskReminder" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        if (enabled) requestNotifPermissionIfNeeded()
                        DailyNudgesManager.scheduleTaskReminder(
                            context = this@MainActivity,
                            enabled = enabled,
                            hour = (call.argument<Number>("hour"))?.toInt() ?: 17,
                            minute = (call.argument<Number>("minute"))?.toInt() ?: 0,
                            dayResetHour = (call.argument<Number>("dayResetHour"))?.toInt() ?: 4,
                        )
                        result.success(true)
                    }

                    "syncTodayNudgeContext" -> {
                        DailyNudgesManager.syncTodayContext(
                            context = this@MainActivity,
                            isoDate = call.argument<String>("isoDate") ?: "",
                            top3Title = call.argument<String>("top3Title"),
                            top3TaskId = call.argument<String>("top3TaskId"),
                            top3StartedOrDone = call.argument<Boolean>("top3StartedOrDone") ?: false,
                            dueTaskId = call.argument<String>("dueTaskId"),
                            dueTaskTitle = call.argument<String>("dueTaskTitle"),
                            dueTaskCount = (call.argument<Number>("dueTaskCount"))?.toInt() ?: 0,
                            workoutLogged = call.argument<Boolean>("workoutLogged") ?: false,
                        )
                        result.success(true)
                    }

                    "markWorkoutLoggedToday" -> {
                        val isoDate = call.argument<String>("isoDate") ?: ""
                        if (isoDate.isNotEmpty()) {
                            DailyNudgesManager.markWorkoutLoggedToday(this@MainActivity, isoDate)
                        }
                        result.success(true)
                    }

                    "scheduleWorkoutRestTimer" -> {
                        val durationSec = (call.argument<Number>("durationSec"))?.toInt() ?: 0
                        if (durationSec > 0) requestNotifPermissionIfNeeded()
                        DailyNudgesManager.scheduleWorkoutRestTimer(this@MainActivity, durationSec)
                        result.success(true)
                    }

                    "scheduleWorkoutCue" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        if (enabled) requestNotifPermissionIfNeeded()
                        DailyNudgesManager.scheduleWorkoutCue(
                            context = this@MainActivity,
                            enabled = enabled,
                            hour = (call.argument<Number>("hour"))?.toInt() ?: 18,
                            minute = (call.argument<Number>("minute"))?.toInt() ?: 0,
                            dayResetHour = (call.argument<Number>("dayResetHour"))?.toInt() ?: 4,
                        )
                        result.success(true)
                    }

                    "scheduleWeeklyReview" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        if (enabled) requestNotifPermissionIfNeeded()
                        DailyNudgesManager.scheduleWeeklyReview(
                            context = this@MainActivity,
                            enabled = enabled,
                            dayOfWeek = (call.argument<Number>("dayOfWeek"))?.toInt() ?: java.util.Calendar.SUNDAY,
                            hour = (call.argument<Number>("hour"))?.toInt() ?: 19,
                            minute = (call.argument<Number>("minute"))?.toInt() ?: 0,
                        )
                        result.success(true)
                    }

                    "markWeeklyReviewDone" -> {
                        val weekKey = call.argument<String>("weekKey") ?: ""
                        if (weekKey.isNotEmpty()) {
                            DailyNudgesManager.markWeeklyReviewDone(this@MainActivity, weekKey)
                        }
                        result.success(true)
                    }

                    "consumePendingProactiveNav" -> {
                        val nPrefs = getSharedPreferences(DailyNudgesManager.PREFS_NAME, Context.MODE_PRIVATE)
                        val bPrefs = getSharedPreferences(BedtimeCueReceiver.PREFS_NAME, Context.MODE_PRIVATE)
                        val out = mapOf(
                            "openWorkout" to nPrefs.getBoolean(DailyNudgesManager.KEY_PENDING_OPEN_WORKOUT, false),
                            "openWeekly" to nPrefs.getBoolean(DailyNudgesManager.KEY_PENDING_OPEN_WEEKLY, false),
                            "openBedtime" to bPrefs.getBoolean(BedtimeCueReceiver.KEY_PENDING_OPEN_BEDTIME, false),
                            "doneTaskId" to nPrefs.getString(DailyNudgesManager.KEY_PENDING_DONE_TASK_ID, null),
                            "focusTaskId" to nPrefs.getString(DailyNudgesManager.KEY_PENDING_FOCUS_TASK_ID, null),
                            "focusTaskTitle" to nPrefs.getString(DailyNudgesManager.KEY_PENDING_FOCUS_TASK_TITLE, null),
                            "startedSleepIso" to bPrefs.getString(BedtimeCueReceiver.KEY_PENDING_STARTED_ISO, null),
                            "startedSleepTargetDate" to bPrefs.getString(BedtimeCueReceiver.KEY_PENDING_STARTED_TARGET_DATE, null),
                        )
                        nPrefs.edit()
                            .putBoolean(DailyNudgesManager.KEY_PENDING_OPEN_WORKOUT, false)
                            .putBoolean(DailyNudgesManager.KEY_PENDING_OPEN_WEEKLY, false)
                            .remove(DailyNudgesManager.KEY_PENDING_DONE_TASK_ID)
                            .remove(DailyNudgesManager.KEY_PENDING_FOCUS_TASK_ID)
                            .remove(DailyNudgesManager.KEY_PENDING_FOCUS_TASK_TITLE)
                            .apply()
                        bPrefs.edit()
                            .putBoolean(BedtimeCueReceiver.KEY_PENDING_OPEN_BEDTIME, false)
                            .remove(BedtimeCueReceiver.KEY_PENDING_STARTED_ISO)
                            .remove(BedtimeCueReceiver.KEY_PENDING_STARTED_TARGET_DATE)
                            .remove(BedtimeCueReceiver.KEY_PENDING_STARTED_FROM_NOTIF_MS)
                            .apply()
                        result.success(out)
                    }

                    "markTodayProgressActive" -> {
                        val date = call.argument<String>("date") ?: ""
                        if (date.isNotEmpty()) {
                            FocusDriftReceiver.markProgressActive(this@MainActivity, date)
                        }
                        result.success(true)
                    }

                    "consumePendingOpenFocusZen" -> {
                        val prefs = getSharedPreferences(FocusDriftReceiver.PREFS_NAME, Context.MODE_PRIVATE)
                        val pending = prefs.getBoolean(FocusDriftReceiver.KEY_PENDING_OPEN_FOCUS, false)
                        if (pending) {
                            prefs.edit().putBoolean(FocusDriftReceiver.KEY_PENDING_OPEN_FOCUS, false).apply()
                        }
                        result.success(pending)
                    }

                    "consumePendingVoiceRitual" -> {
                        val prefs = getSharedPreferences(FocusDriftReceiver.PREFS_NAME, Context.MODE_PRIVATE)
                        val mode = prefs.getString(FocusDriftReceiver.KEY_PENDING_VOICE_RITUAL, null)
                        if (mode != null) {
                            prefs.edit().remove(FocusDriftReceiver.KEY_PENDING_VOICE_RITUAL).apply()
                        }
                        result.success(mode)
                    }

                    else -> result.notImplemented()
                }
            }
        }

        liveAudioEvents = EventChannel(flutterEngine.dartExecutor.binaryMessenger, LIVE_AUDIO_EVENTS).apply {
            setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    liveAudioEngine.attachEventSink(events)
                }

                override fun onCancel(arguments: Any?) {
                    liveAudioEngine.attachEventSink(null)
                }
            })
        }

        liveAudioChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, LIVE_AUDIO_CHANNEL).apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "requestMicPermission" -> {
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                            result.success(true)
                        } else {
                            pendingAudioPermResult?.success(false)
                            pendingAudioPermResult = result
                            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQ_RECORD_AUDIO)
                        }
                    }

                    "start" -> {
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                            result.error("PERMISSION_DENIED", "Microphone permission is required.", null)
                        } else {
                            val ok = liveAudioEngine.start()
                            if (ok) {
                                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            }
                            result.success(ok)
                        }
                    }

                    "setMuted" -> {
                        val isMuted = call.argument<Boolean>("muted") ?: false
                        liveAudioEngine.setMuted(isMuted)
                        result.success(true)
                    }

                    "writePlaybackPcm" -> {
                        val pcm = call.argument<ByteArray>("pcm")
                        if (pcm != null) {
                            liveAudioEngine.writePlaybackPcm(pcm)
                        }
                        result.success(true)
                    }

                    "clearPlayback" -> {
                        liveAudioEngine.clearPlayback()
                        result.success(true)
                    }

                    "stop" -> {
                        liveAudioEngine.stop()
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                        result.success(true)
                    }

                    else -> result.notImplemented()
                }
            }
        }
    }

    private fun hasUsageStatsAccess(): Boolean {
        return try {
            val appOps = getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    packageName,
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    packageName,
                )
            }
            mode == AppOpsManager.MODE_ALLOWED
        } catch (_: Exception) {
            false
        }
    }

    private fun queryTodayScreenTimeMins(dayResetHour: Int): Int? {
        if (!hasUsageStatsAccess()) return null
        return try {
            val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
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
                        val delta = (event.timeStamp - started).coerceAtMost(4 * 60 * 60_000L)
                        totalMs += delta
                    }
                }
            }

            // Include currently foreground app session up to now
            for ((_, started) in activeStart) {
                if (nowMs > started) {
                    totalMs += (nowMs - started).coerceAtMost(4 * 60 * 60_000L)
                }
            }

            val mins = (totalMs / 60_000L).toInt().coerceIn(0, 1440)
            if (mins > 0) {
                mins
            } else {
                // Fallback to aggregated daily stats if event stream was trimmed by OEM
                val agg = usm.queryAndAggregateUsageStats(startMs, nowMs)
                var aggMs = 0L
                for ((pkg, stats) in agg) {
                    if (pkg == "com.android.systemui" || pkg.contains("launcher")) continue
                    aggMs += stats.totalTimeInForeground
                }
                (aggMs / 60_000L).toInt().coerceIn(0, 1440)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun captureShutdownIntent(intent: Intent?, notifyFlutter: Boolean) {
        if (intent == null) return
        val openShutdown = intent.getBooleanExtra(ShutdownReminderReceiver.EXTRA_OPEN_SHUTDOWN, false)
        if (!openShutdown) return

        intent.removeExtra(ShutdownReminderReceiver.EXTRA_OPEN_SHUTDOWN)
        ShutdownReminderReceiver.cancelNotification(this)

        if (notifyFlutter && signalsChannel != null) {
            signalsChannel?.invokeMethod("onShutdownNotificationTapped", true)
        } else {
            getSharedPreferences(ShutdownReminderReceiver.PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(ShutdownReminderReceiver.KEY_PENDING_OPEN, true)
                .apply()
        }
    }

    private fun captureProactiveIntents(intent: Intent?, notifyFlutter: Boolean) {
        if (intent == null) return

        val openFocusZen = intent.getBooleanExtra(FocusDriftReceiver.EXTRA_OPEN_FOCUS_ZEN, false)
        if (openFocusZen) {
            intent.removeExtra(FocusDriftReceiver.EXTRA_OPEN_FOCUS_ZEN)
            val focusTaskId = intent.getStringExtra(DailyNudgesManager.EXTRA_FOCUS_TASK_ID)
            val focusTaskTitle = intent.getStringExtra(DailyNudgesManager.EXTRA_FOCUS_TASK_TITLE)
            intent.removeExtra(DailyNudgesManager.EXTRA_FOCUS_TASK_ID)
            intent.removeExtra(DailyNudgesManager.EXTRA_FOCUS_TASK_TITLE)
            FocusDriftReceiver.cancelNotification(this)
            DailyNudgesManager.cancelNotification(this, DailyNudgesManager.NOTIF_MORNING)
            DailyNudgesManager.cancelNotification(this, DailyNudgesManager.NOTIF_TASK)
            if (notifyFlutter && signalsChannel != null) {
                signalsChannel?.invokeMethod("onFocusDriftNotificationTapped", mapOf(
                    "taskId" to focusTaskId,
                    "taskTitle" to focusTaskTitle,
                ))
            } else {
                getSharedPreferences(FocusDriftReceiver.PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(FocusDriftReceiver.KEY_PENDING_OPEN_FOCUS, true)
                    .apply()
                if (!focusTaskId.isNullOrEmpty() || !focusTaskTitle.isNullOrEmpty()) {
                    getSharedPreferences(DailyNudgesManager.PREFS_NAME, Context.MODE_PRIVATE)
                        .edit()
                        .putString(DailyNudgesManager.KEY_PENDING_FOCUS_TASK_ID, focusTaskId)
                        .putString(DailyNudgesManager.KEY_PENDING_FOCUS_TASK_TITLE, focusTaskTitle)
                        .apply()
                }
            }
        }

        if (intent.getBooleanExtra(BedtimeCueReceiver.EXTRA_OPEN_BEDTIME, false)) {
            intent.removeExtra(BedtimeCueReceiver.EXTRA_OPEN_BEDTIME)
            BedtimeCueReceiver.cancelNotification(this)
            FocusDriftReceiver.cancelLateNight(this)
            if (notifyFlutter && signalsChannel != null) {
                signalsChannel?.invokeMethod("onBedtimeCueNotificationTapped", true)
            } else {
                getSharedPreferences(BedtimeCueReceiver.PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(BedtimeCueReceiver.KEY_PENDING_OPEN_BEDTIME, true)
                    .apply()
            }
        }

        if (intent.getBooleanExtra(DailyNudgesManager.EXTRA_OPEN_WORKOUT, false)) {
            intent.removeExtra(DailyNudgesManager.EXTRA_OPEN_WORKOUT)
            DailyNudgesManager.cancelNotification(this, DailyNudgesManager.NOTIF_REST)
            DailyNudgesManager.cancelNotification(this, DailyNudgesManager.NOTIF_WORKOUT)
            if (notifyFlutter && signalsChannel != null) {
                signalsChannel?.invokeMethod("onWorkoutNotificationTapped", true)
            } else {
                getSharedPreferences(DailyNudgesManager.PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(DailyNudgesManager.KEY_PENDING_OPEN_WORKOUT, true)
                    .apply()
            }
        }

        if (intent.getBooleanExtra(DailyNudgesManager.EXTRA_OPEN_WEEKLY, false)) {
            intent.removeExtra(DailyNudgesManager.EXTRA_OPEN_WEEKLY)
            DailyNudgesManager.cancelNotification(this, DailyNudgesManager.NOTIF_WEEKLY)
            if (notifyFlutter && signalsChannel != null) {
                signalsChannel?.invokeMethod("onWeeklyReviewNotificationTapped", true)
            } else {
                getSharedPreferences(DailyNudgesManager.PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(DailyNudgesManager.KEY_PENDING_OPEN_WEEKLY, true)
                    .apply()
            }
        }

        val voiceRitual = intent.getStringExtra(FocusDriftReceiver.EXTRA_OPEN_VOICE_RITUAL)
        if (!voiceRitual.isNullOrBlank()) {
            intent.removeExtra(FocusDriftReceiver.EXTRA_OPEN_VOICE_RITUAL)
            ShutdownReminderReceiver.cancelNotification(this)
            SleepWatchService.cancelWakeNotification(this)
            if (notifyFlutter && signalsChannel != null) {
                signalsChannel?.invokeMethod("onVoiceRitualNotificationTapped", voiceRitual)
            } else {
                getSharedPreferences(FocusDriftReceiver.PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putString(FocusDriftReceiver.KEY_PENDING_VOICE_RITUAL, voiceRitual)
                    .apply()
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
        BedtimeCueReceiver.cancelNotification(this)

        requestNotifPermissionIfNeeded()

        launchSleepService()
    }

    private fun requestNotifPermissionIfNeeded() {
        if (notifPermissionPrompted) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifPermissionPrompted = true
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_POST_NOTIFICATIONS)
        }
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

    override fun onDestroy() {
        liveSignalsChannel = null
        liveAudioEngineInstance?.stop()
        liveAudioEngineInstance = null
        pendingAudioPermResult?.error("CANCELLED", "Activity destroyed during permission request.", null)
        pendingAudioPermResult = null
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_RECORD_AUDIO) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            pendingAudioPermResult?.success(granted)
            pendingAudioPermResult = null
            return
        }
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
