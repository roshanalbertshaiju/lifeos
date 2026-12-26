package com.dailyos.daily_os_app

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.EventChannel
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.sqrt

/**
 * Low-latency bidirectional PCM audio engine for Gemini Live API:
 * - Captures 16 kHz, 16-bit LE mono PCM with hardware AEC & NoiseSuppressor
 * - Plays back 24 kHz, 16-bit LE mono PCM with automatic speakerphone/headset routing & AudioFocus
 * - Instant flush on voice barge-in
 */
class LiveAudioEngine(private val context: Context) {
    companion object {
        private const val INPUT_SAMPLE_RATE = 16_000
        private const val OUTPUT_SAMPLE_RATE = 24_000
        private const val CHUNK_SAMPLES = 1_600 // 100ms at 16kHz
        private const val CHUNK_BYTES = CHUNK_SAMPLES * 2
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val running = AtomicBoolean(false)
    private val muted = AtomicBoolean(false)
    private val playbackQueue = LinkedBlockingQueue<ByteArray>(200)
    private val playbackLock = Any()

    @Volatile
    private var eventSink: EventChannel.EventSink? = null

    @Volatile
    private var audioRecord: AudioRecord? = null
    @Volatile
    private var audioTrack: AudioTrack? = null
    @Volatile
    private var aec: AcousticEchoCanceler? = null
    @Volatile
    private var noiseSuppressor: NoiseSuppressor? = null
    private var audioFocusRequest: AudioFocusRequest? = null
    private var prevAudioMode: Int = AudioManager.MODE_NORMAL
    private var prevSpeakerphoneOn: Boolean = false
    @Volatile
    private var captureThread: Thread? = null
    @Volatile
    private var playbackThread: Thread? = null

    fun attachEventSink(sink: EventChannel.EventSink?) {
        eventSink = sink
    }

    @SuppressLint("MissingPermission")
    fun start(): Boolean {
        if (running.get()) return true

        val minRecBuf = AudioRecord.getMinBufferSize(
            INPUT_SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        if (minRecBuf <= 0) return false

        val recBufSize = maxOf(minRecBuf * 2, CHUNK_BYTES * 4)
        val record = try {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                INPUT_SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                recBufSize,
            )
        } catch (_: Exception) {
            return false
        }

        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            return false
        }

        // Enable hardware acoustic echo cancellation & noise suppression when supported
        try {
            val sessionId = record.audioSessionId
            if (AcousticEchoCanceler.isAvailable()) {
                aec = AcousticEchoCanceler.create(sessionId)?.apply { enabled = true }
            }
            if (NoiseSuppressor.isAvailable()) {
                noiseSuppressor = NoiseSuppressor.create(sessionId)?.apply { enabled = true }
            }
        } catch (_: Exception) {
            // Optional audio effects; continue cleanly if OEM blocks them
        }

        val minPlayBuf = AudioTrack.getMinBufferSize(
            OUTPUT_SAMPLE_RATE,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        val playBufSize = maxOf(minPlayBuf * 2, 4_800 * 2) // >= 200ms buffer at 24kHz
        val track = try {
            AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(OUTPUT_SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build(),
                )
                .setBufferSizeInBytes(playBufSize)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        } catch (_: Exception) {
            record.release()
            return false
        }

        audioRecord = record
        audioTrack = track
        playbackQueue.clear()
        muted.set(false)
        configurePhoneAudioRouting()
        running.set(true)

        try {
            record.startRecording()
            track.play()
        } catch (_: Exception) {
            stop()
            return false
        }

        captureThread = Thread({ captureLoop(record) }, "DailyOsLiveCapture").apply { start() }
        playbackThread = Thread({ playbackLoop(track) }, "DailyOsLivePlayback").apply { start() }
        return true
    }

    private fun configurePhoneAudioRouting() {
        try {
            prevAudioMode = audioManager.mode
            @Suppress("DEPRECATION")
            prevSpeakerphoneOn = audioManager.isSpeakerphoneOn

            // Pause background music/videos while Live AI Talk is active
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val attrs = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .setWillPauseWhenDucked(true)
                    .build()
                audioFocusRequest = req
                audioManager.requestAudioFocus(req)
            }

            audioManager.mode = AudioManager.MODE_IN_COMMUNICATION

            // Route to loudspeaker ONLY if no headphones / Bluetooth / USB headset is connected
            val outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            val hasExternalHeadset = outputs.any { dev ->
                dev.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                    dev.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                    dev.type == AudioDeviceInfo.TYPE_USB_HEADSET ||
                    dev.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                    dev.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                    (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                        dev.type == AudioDeviceInfo.TYPE_BLE_HEADSET)
            }

            if (!hasExternalHeadset) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val speaker = audioManager.availableCommunicationDevices
                        .firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                    if (speaker != null) {
                        audioManager.setCommunicationDevice(speaker)
                    }
                } else {
                    @Suppress("DEPRECATION")
                    audioManager.isSpeakerphoneOn = true
                }
            }
        } catch (_: Exception) {
            // Fall back cleanly to default system routing
        }
    }

    private fun restorePhoneAudioRouting() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice()
            } else {
                @Suppress("DEPRECATION")
                audioManager.isSpeakerphoneOn = prevSpeakerphoneOn
            }
            audioManager.mode = prevAudioMode
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
                audioFocusRequest = null
            }
        } catch (_: Exception) {
            // Ignore restore errors
        }
    }

    fun setMuted(isMuted: Boolean) {
        muted.set(isMuted)
    }

    fun writePlaybackPcm(pcmBytes: ByteArray) {
        if (!running.get() || pcmBytes.isEmpty()) return
        if (!playbackQueue.offer(pcmBytes)) {
            playbackQueue.poll()
            playbackQueue.offer(pcmBytes)
        }
    }

    fun clearPlayback() {
        playbackQueue.clear()
        synchronized(playbackLock) {
            val track = audioTrack ?: return
            try {
                track.pause()
                track.flush()
                if (running.get()) {
                    track.play()
                }
            } catch (_: Exception) {
                // Ignore AudioTrack state race during teardown
            }
        }
        emitEvent(mapOf("type" to "outputLevel", "level" to 0.0, "playing" to false))
    }

    fun stop() {
        if (!running.getAndSet(false)) {
            releaseAudioObjects()
            return
        }
        playbackQueue.clear()
        // Unblock playback thread waiting on take()
        playbackQueue.offer(ByteArray(0))

        try {
            audioRecord?.stop()
        } catch (_: Exception) {
        }
        synchronized(playbackLock) {
            try {
                audioTrack?.pause()
                audioTrack?.flush()
                audioTrack?.stop()
            } catch (_: Exception) {
            }
        }

        val cThread = captureThread
        val pThread = playbackThread
        cThread?.interrupt()
        pThread?.interrupt()
        try {
            cThread?.join(500)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
        try {
            pThread?.join(500)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
        captureThread = null
        playbackThread = null

        releaseAudioObjects()
        restorePhoneAudioRouting()
    }

    private fun releaseAudioObjects() {
        try {
            aec?.release()
        } catch (_: Exception) {
        }
        aec = null

        try {
            noiseSuppressor?.release()
        } catch (_: Exception) {
        }
        noiseSuppressor = null

        try {
            audioRecord?.release()
        } catch (_: Exception) {
        }
        audioRecord = null

        try {
            audioTrack?.release()
        } catch (_: Exception) {
        }
        audioTrack = null
    }

    private fun captureLoop(record: AudioRecord) {
        val buffer = ByteArray(CHUNK_BYTES)
        var consecutiveErrors = 0
        while (running.get() && !Thread.currentThread().isInterrupted) {
            var filled = 0
            var readFailed = false
            while (filled < CHUNK_BYTES && running.get()) {
                val read = record.read(buffer, filled, CHUNK_BYTES - filled)
                if (read <= 0) {
                    readFailed = true
                    break
                }
                filled += read
            }
            if (readFailed) {
                consecutiveErrors++
                if (consecutiveErrors >= 10) {
                    break
                }
                try {
                    Thread.sleep(25)
                } catch (_: InterruptedException) {
                    break
                }
                continue
            }
            consecutiveErrors = 0
            if (filled <= 0 || !running.get()) continue
            if (muted.get()) continue

            val chunk = if (filled == CHUNK_BYTES) buffer.copyOf() else buffer.copyOf(filled)
            val rms = computePcm16Rms(chunk)
            emitEvent(
                mapOf(
                    "type" to "mic",
                    "pcm" to chunk,
                    "rms" to rms,
                ),
            )
        }
    }

    private fun playbackLoop(track: AudioTrack) {
        var wasPlaying = false
        while (running.get() && !Thread.currentThread().isInterrupted) {
            val chunk = try {
                playbackQueue.poll(180, java.util.concurrent.TimeUnit.MILLISECONDS)
            } catch (_: InterruptedException) {
                break
            }
            if (!running.get()) break
            if (chunk == null || chunk.isEmpty()) {
                if (wasPlaying) {
                    wasPlaying = false
                    emitEvent(mapOf("type" to "outputLevel", "level" to 0.0, "playing" to false))
                }
                continue
            }

            wasPlaying = true
            val rms = computePcm16Rms(chunk)
            emitEvent(
                mapOf(
                    "type" to "outputLevel",
                    "level" to (rms * 4.5).coerceIn(0.0, 1.0),
                    "playing" to true,
                ),
            )
            try {
                track.write(chunk, 0, chunk.size, AudioTrack.WRITE_BLOCKING)
            } catch (_: Exception) {
                // Ignore if track flushed/stopped concurrently
            }
        }
        if (wasPlaying) {
            emitEvent(mapOf("type" to "outputLevel", "level" to 0.0, "playing" to false))
        }
    }

    private fun computePcm16Rms(bytes: ByteArray): Double {
        val sampleCount = bytes.size / 2
        if (sampleCount <= 0) return 0.0
        var sumSq = 0.0
        var i = 0
        while (i + 1 < bytes.size) {
            val lo = bytes[i].toInt() and 0xFF
            val hi = bytes[i + 1].toInt()
            val sample = ((hi shl 8) or lo).toShort().toDouble() / 32768.0
            sumSq += sample * sample
            i += 2
        }
        return sqrt(sumSq / sampleCount)
    }

    private fun emitEvent(payload: Map<String, Any>) {
        val sink = eventSink ?: return
        mainHandler.post {
            try {
                sink.success(payload)
            } catch (_: Exception) {
                // Sink detached during teardown
            }
        }
    }
}
