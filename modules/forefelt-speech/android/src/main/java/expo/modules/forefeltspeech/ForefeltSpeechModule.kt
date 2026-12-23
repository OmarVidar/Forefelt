package expo.modules.forefeltspeech

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.util.UUID
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.tanh

internal class LiveAudioStartOptions : Record {
  @Field
  var initialRoute: String? = null

  @Field
  var cellphoneEffect: Boolean? = null

  @Field
  var proximitySensor: Boolean? = null

  @Field
  var backgroundCall: Boolean? = null

  @Field
  var callTitle: String? = null

  @Field
  var callSubtitle: String? = null
}

internal class LiveCallNotificationUpdate : Record {
  @Field
  var title: String? = null

  @Field
  var subtitle: String? = null

  @Field
  var muted: Boolean? = null

  @Field
  var speakerOn: Boolean? = null
}

private class BiquadFilter {
  private var b0 = 1.0
  private var b1 = 0.0
  private var b2 = 0.0
  private var a1 = 0.0
  private var a2 = 0.0
  private var z1 = 0.0
  private var z2 = 0.0

  fun reset() {
    z1 = 0.0
    z2 = 0.0
  }

  fun configureHighPass(sampleRate: Double, cutoff: Double, q: Double) {
    val clampedCutoff = min(max(cutoff, 20.0), sampleRate * 0.45)
    val w0 = 2.0 * PI * clampedCutoff / sampleRate
    val cosw = cos(w0)
    val sinw = sin(w0)
    val alpha = sinw / (2.0 * q)
    val a0 = 1.0 + alpha

    b0 = ((1.0 + cosw) * 0.5) / a0
    b1 = -(1.0 + cosw) / a0
    b2 = ((1.0 + cosw) * 0.5) / a0
    a1 = (-2.0 * cosw) / a0
    a2 = (1.0 - alpha) / a0
  }

  fun configureLowPass(sampleRate: Double, cutoff: Double, q: Double) {
    val clampedCutoff = min(max(cutoff, 200.0), sampleRate * 0.42)
    val w0 = 2.0 * PI * clampedCutoff / sampleRate
    val cosw = cos(w0)
    val sinw = sin(w0)
    val alpha = sinw / (2.0 * q)
    val a0 = 1.0 + alpha

    b0 = ((1.0 - cosw) * 0.5) / a0
    b1 = (1.0 - cosw) / a0
    b2 = ((1.0 - cosw) * 0.5) / a0
    a1 = (-2.0 * cosw) / a0
    a2 = (1.0 - alpha) / a0
  }

  fun configurePeaking(sampleRate: Double, centerFreq: Double, q: Double, gainDb: Double) {
    val clampedFreq = min(max(centerFreq, 200.0), sampleRate * 0.42)
    val amp = 10.0.pow(gainDb / 40.0)
    val w0 = 2.0 * PI * clampedFreq / sampleRate
    val cosw = cos(w0)
    val sinw = sin(w0)
    val alpha = sinw / (2.0 * q)
    val a0 = 1.0 + alpha / amp

    b0 = (1.0 + alpha * amp) / a0
    b1 = (-2.0 * cosw) / a0
    b2 = (1.0 - alpha * amp) / a0
    a1 = (-2.0 * cosw) / a0
    a2 = (1.0 - alpha / amp) / a0
  }

  fun process(input: Double): Double {
    val out = b0 * input + z1
    z1 = b1 * input - a1 * out + z2
    z2 = b2 * input - a2 * out
    return out
  }
}

private class CellphoneVoiceProcessor {
  private val highPass = BiquadFilter()
  private val lowPass1 = BiquadFilter()
  private val lowPass2 = BiquadFilter()
  private val presencePeak = BiquadFilter()

  private var configuredSampleRate = 0.0
  private var envelope = 0.0
  private var attackCoeff = 0.99
  private var releaseCoeff = 0.999

  fun reset() {
    highPass.reset()
    lowPass1.reset()
    lowPass2.reset()
    presencePeak.reset()
    envelope = 0.0
  }

  private fun ensureConfigured(sampleRate: Double) {
    if (abs(sampleRate - configuredSampleRate) <= 1.0) return
    configuredSampleRate = sampleRate
    highPass.configureHighPass(sampleRate, 320.0, 0.7071)
    lowPass1.configureLowPass(sampleRate, 3_350.0, 0.7071)
    lowPass2.configureLowPass(sampleRate, 3_350.0, 0.7071)
    presencePeak.configurePeaking(sampleRate, 1_650.0, 1.05, 2.8)
    attackCoeff = exp(-1.0 / (0.004 * sampleRate))
    releaseCoeff = exp(-1.0 / (0.080 * sampleRate))
    reset()
  }

  fun processPcm16(pcmBytes: ByteArray, sampleRate: Double): ByteArray {
    ensureConfigured(sampleRate)

    val out = ByteArray(pcmBytes.size)
    val sampleCount = pcmBytes.size / 2
    val threshold = 0.16
    val compExponent = (1.0 / 2.5) - 1.0
    val makeupGain = 1.22
    val drive = 1.15
    val normTanh = tanh(drive)

    for (index in 0 until sampleCount) {
      val offset = index * 2
      val lo = pcmBytes[offset].toInt() and 0xff
      val hi = pcmBytes[offset + 1].toInt() shl 8
      val signed = (hi or lo).toShort().toInt()
      var x = signed / 32_768.0

      x = highPass.process(x)
      x = lowPass1.process(x)
      x = lowPass2.process(x)
      x = presencePeak.process(x)

      val absX = abs(x)
      envelope = if (absX > envelope) {
        attackCoeff * envelope + (1.0 - attackCoeff) * absX
      } else {
        releaseCoeff * envelope + (1.0 - releaseCoeff) * absX
      }

      val gain = if (envelope > threshold) (envelope / threshold).pow(compExponent) else 1.0
      val shaped = max(-0.96, min(0.96, tanh(x * gain * makeupGain * drive) / normTanh))
      val intSample = (shaped * Short.MAX_VALUE.toDouble()).roundToInt()
        .coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt())

      out[offset] = (intSample and 0xff).toByte()
      out[offset + 1] = ((intSample ushr 8) and 0xff).toByte()
    }

    return out
  }
}

private sealed class PlaybackCommand {
  data class AudioChunk(val epoch: Int, val bytes: ByteArray, val sampleRate: Int) : PlaybackCommand()
  data class FlushTurn(val epoch: Int) : PlaybackCommand()
  object Reset : PlaybackCommand()
  object Shutdown : PlaybackCommand()
}

class ForefeltSpeechModule : Module(), LiveCallNotificationCallbacks {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val liveAudioActive = AtomicBoolean(false)

  @Volatile
  private var liveMuted = false

  @Volatile
  private var liveSpeakerOn = true

  @Volatile
  private var liveResolvedRoute = "speaker"

  @Volatile
  private var liveCellphoneEffect = false

  @Volatile
  private var liveProximityEnabled = false

  @Volatile
  private var liveBackgroundCall = false

  private var audioRecord: AudioRecord? = null
  private var acousticEchoCanceler: AcousticEchoCanceler? = null
  private var noiseSuppressor: NoiseSuppressor? = null
  private var captureThread: Thread? = null

  private val dspLock = Any()
  private val cellphoneProcessor = CellphoneVoiceProcessor()

  private val playbackEpoch = AtomicInteger(0)
  private val playbackQueue = LinkedBlockingQueue<PlaybackCommand>()
  private val trackRefLock = Any()

  @Volatile
  private var activeAudioTrack: AudioTrack? = null
  private var playbackWorkerThread: Thread? = null

  private var previousAudioMode: Int? = null
  private var previousSpeakerphoneOn: Boolean? = null
  private var audioFocusRequest: AudioFocusRequest? = null
  private var audioDeviceCallback: AudioDeviceCallback? = null

  private val proximityLock = Any()
  private var proximityWakeLock: PowerManager.WakeLock? = null
  private var cpuWakeLock: PowerManager.WakeLock? = null

  private val voiceNoteLock = Any()
  private val voiceNoteHandler = Handler(Looper.getMainLooper())
  private var voiceNoteRecorder: MediaRecorder? = null
  private var voiceNoteFile: File? = null
  private var voiceNoteStartedAtMs = 0L
  private var voiceNoteMeterRunnable: Runnable? = null

  private var voiceNotePlayer: MediaPlayer? = null
  private var voiceNotePlayingId: String? = null
  private var voiceNotePlayingUri: String? = null
  private var voiceNotePlayerPrepared = false
  private var voiceNoteProgressRunnable: Runnable? = null

  override fun definition() = ModuleDefinition {
    Name("ForefeltSpeech")

    Events(
      "onTranscription",
      "onSpeechState",
      "onSpeechError",
      "onLiveAudioChunk",
      "onLiveAudioState",
      "onLiveAudioRouteChange",
      "onLiveCallControl",
      "onVoiceNoteMeter",
      "onVoiceNotePlayback"
    )

    AsyncFunction("requestPermissionsAsync") {
      mapOf(
        "speech" to "denied",
        "microphone" to hasMicrophonePermission()
      )
    }

    /*
     * Android's user-facing permission prompt is requested from the
     * rehearsal-ready screen through Expo Camera's proven permission API.
     *
     * This native method reports the resulting permission state so the
     * ForefeltSpeech contract remains complete on Android.
     */
    AsyncFunction("requestMicrophonePermissionAsync") {
      hasMicrophonePermission()
    }

    AsyncFunction("startAsync") { _: String?, promise: Promise ->
      promise.reject(
        "ERR_ON_DEVICE_UNAVAILABLE",
        "On-device speech recognition is not available on Android yet.",
        null
      )
    }

    AsyncFunction("stopAsync") {
      emitEvent(
        "onSpeechState",
        mapOf("state" to "idle")
      )
    }

    AsyncFunction("cancelAsync") {
      emitEvent(
        "onSpeechState",
        mapOf("state" to "idle")
      )
    }

    AsyncFunction("startLiveAudioAsync") { options: LiveAudioStartOptions?, promise: Promise ->
      try {
        startLiveAudio(options)
        promise.resolve(null)
      } catch (error: Throwable) {
        stopLiveAudioInternal(emitStopped = false)

        promise.reject(
          "ERR_LIVE_AUDIO",
          "Realtime audio could not start.",
          error
        )
      }
    }

    AsyncFunction("setLiveMutedAsync") { muted: Boolean ->
      liveMuted = muted
      if (liveBackgroundCall) {
        ForefeltCallBridge.muted = muted
        ForefeltCallForegroundService.refreshNotification(context)
      }

      emitEvent(
        "onLiveAudioState",
        mapOf(
          "state" to if (muted) "muted" else "listening"
        )
      )
    }

    AsyncFunction("setLiveSpeakerAsync") { enabled: Boolean ->
      liveSpeakerOn = enabled
      if (liveAudioActive.get()) {
        applyCommunicationRoute(enabled)
        updateProximityMonitoring()
        emitCurrentRoute()
      } else {
        liveResolvedRoute = if (enabled) "speaker" else "earpiece"
      }
      if (liveBackgroundCall) {
        ForefeltCallBridge.speakerOn = liveSpeakerOn
        ForefeltCallBridge.audioRoute = liveResolvedRoute
        ForefeltCallForegroundService.refreshNotification(context)
      }
      liveSpeakerOn
    }

    AsyncFunction("setLiveCellphoneEffectAsync") { enabled: Boolean ->
      liveCellphoneEffect = enabled
      synchronized(dspLock) {
        cellphoneProcessor.reset()
      }
    }

    AsyncFunction("updateLiveCallNotificationAsync") { update: LiveCallNotificationUpdate? ->
      if (!liveAudioActive.get() || !liveBackgroundCall || update == null) {
        return@AsyncFunction
      }
      update.title?.trim()?.takeIf { it.isNotEmpty() }?.let {
        ForefeltCallBridge.callerTitle = it
      }
      update.subtitle?.trim()?.takeIf { it.isNotEmpty() }?.let {
        ForefeltCallBridge.statusSubtitle = it
      }
      update.muted?.let {
        ForefeltCallBridge.muted = it
      }
      update.speakerOn?.let {
        ForefeltCallBridge.speakerOn = it
      }
      ForefeltCallBridge.audioRoute = liveResolvedRoute
      ForefeltCallForegroundService.refreshNotification(context)
    }

    AsyncFunction("playLiveAudioAsync") {
        data: String,
        sampleRate: Double,
        promise: Promise ->

      try {
        playLiveAudio(
          encoded = data,
          sampleRate = sampleRate
        )

        promise.resolve(null)
      } catch (error: Throwable) {
        promise.reject(
          "ERR_LIVE_PLAYBACK",
          "Realtime audio could not be played.",
          error
        )
      }
    }

    AsyncFunction("flushLivePlaybackAsync") {
      if (liveAudioActive.get()) {
        playbackQueue.offer(PlaybackCommand.FlushTurn(playbackEpoch.get()))
      }
    }

    AsyncFunction("stopLivePlaybackAsync") {
      resetLivePlayback()
    }

    AsyncFunction("stopLiveAudioAsync") {
      stopLiveAudioInternal(emitStopped = true)
    }

    AsyncFunction("startVoiceNoteRecordingAsync") { promise: Promise ->
      try {
        startVoiceNoteRecording()
        promise.resolve(null)
      } catch (error: Throwable) {
        cancelVoiceNoteRecordingInternal()
        promise.reject("ERR_VOICE_NOTE_RECORD", error.message ?: "Voice note recording could not start.", error)
      }
    }

    AsyncFunction("stopVoiceNoteRecordingAsync") { promise: Promise ->
      try {
        promise.resolve(stopVoiceNoteRecording())
      } catch (error: Throwable) {
        cancelVoiceNoteRecordingInternal()
        promise.reject("ERR_VOICE_NOTE_STOP", error.message ?: "Voice note could not be saved.", error)
      }
    }

    AsyncFunction("cancelVoiceNoteRecordingAsync") {
      cancelVoiceNoteRecordingInternal()
    }

    AsyncFunction("playVoiceNoteAsync") { id: String, uri: String, promise: Promise ->
      try {
        playVoiceNote(id, uri)
        promise.resolve(null)
      } catch (error: Throwable) {
        stopVoiceNotePlaybackInternal(emitIdle = true)
        promise.reject("ERR_VOICE_NOTE_PLAY", error.message ?: "Voice note could not play.", error)
      }
    }

    AsyncFunction("pauseVoiceNoteAsync") {
      pauseVoiceNotePlayback()
    }

    AsyncFunction("seekVoiceNoteAsync") { positionMs: Double ->
      seekVoiceNotePlayback(positionMs.toInt())
    }

    AsyncFunction("stopVoiceNotePlaybackAsync") {
      stopVoiceNotePlaybackInternal(emitIdle = true)
    }

    OnDestroy {
      cancelVoiceNoteRecordingInternal()
      stopVoiceNotePlaybackInternal(emitIdle = false)
      stopLiveAudioInternal(emitStopped = false)
      shutdownPlaybackWorker()
    }
  }

  private fun hasMicrophonePermission(): Boolean {
    return context.checkSelfPermission(
      Manifest.permission.RECORD_AUDIO
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun startLiveAudio(options: LiveAudioStartOptions?) {
    if (!hasMicrophonePermission()) {
      throw SecurityException(
        "Microphone permission is required."
      )
    }

    stopLiveAudioInternal(emitStopped = false)

    val initialRoute = options?.initialRoute ?: "speaker"
    liveSpeakerOn = initialRoute == "speaker"
    liveCellphoneEffect = options?.cellphoneEffect ?: false
    liveProximityEnabled = options?.proximitySensor ?: false
    liveBackgroundCall = options?.backgroundCall ?: false
    synchronized(dspLock) {
      cellphoneProcessor.reset()
    }

    val minBufferBytes = AudioRecord.getMinBufferSize(
      CAPTURE_SAMPLE_RATE,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT
    )

    if (minBufferBytes <= 0) {
      throw IllegalStateException(
        "Android did not provide a usable microphone buffer."
      )
    }

    val recordBufferBytes = max(
      minBufferBytes * 2,
      CAPTURE_FRAME_SAMPLES * PCM16_BYTES_PER_SAMPLE * 4
    )

    val record = AudioRecord.Builder()
      .setAudioSource(
        MediaRecorder.AudioSource.VOICE_COMMUNICATION
      )
      .setAudioFormat(
        AudioFormat.Builder()
          .setEncoding(
            AudioFormat.ENCODING_PCM_16BIT
          )
          .setSampleRate(
            CAPTURE_SAMPLE_RATE
          )
          .setChannelMask(
            AudioFormat.CHANNEL_IN_MONO
          )
          .build()
      )
      .setBufferSizeInBytes(
        recordBufferBytes
      )
      .build()

    if (record.state != AudioRecord.STATE_INITIALIZED) {
      record.release()

      throw IllegalStateException(
        "Android microphone initialization failed."
      )
    }

    configureCommunicationAudio()

    acousticEchoCanceler =
      if (AcousticEchoCanceler.isAvailable()) {
        AcousticEchoCanceler
          .create(record.audioSessionId)
          ?.also { canceler ->
            runCatching {
              canceler.enabled = true
            }
          }
      } else {
        null
      }

    noiseSuppressor =
      if (NoiseSuppressor.isAvailable()) {
        NoiseSuppressor
          .create(record.audioSessionId)
          ?.also { suppressor ->
            runCatching {
              suppressor.enabled = true
            }
          }
      } else {
        null
      }

    liveMuted = false
    audioRecord = record

    ensurePlaybackWorkerStarted()
    resetLivePlayback()

    record.startRecording()

    if (
      record.recordingState
      != AudioRecord.RECORDSTATE_RECORDING
    ) {
      stopLiveAudioInternal(
        emitStopped = false
      )

      throw IllegalStateException(
        "Android microphone did not enter the recording state."
      )
    }

    liveAudioActive.set(true)
    updateProximityMonitoring()
    emitCurrentRoute()

    if (liveBackgroundCall) {
      acquireCpuWakeLock()
      ForefeltCallBridge.callerTitle =
        options?.callTitle?.trim()?.takeIf { it.isNotEmpty() } ?: "Forefelt"
      ForefeltCallBridge.statusSubtitle =
        options?.callSubtitle?.trim()?.takeIf { it.isNotEmpty() } ?: "Calling"
      ForefeltCallBridge.muted = false
      ForefeltCallBridge.speakerOn = liveSpeakerOn
      ForefeltCallBridge.audioRoute = liveResolvedRoute
      ForefeltCallBridge.startedAtMs = System.currentTimeMillis()
      ForefeltCallBridge.callbacks = this
      ForefeltCallForegroundService.start(context)
    }

    val thread = Thread(
      {
        captureLoop(record)
      },
      "ForefeltLiveAudioCapture"
    )

    captureThread = thread
    thread.start()

    emitEvent(
      "onLiveAudioState",
      mapOf("state" to "listening")
    )
  }

  private fun captureLoop(
    record: AudioRecord
  ) {
    val samples =
      ShortArray(CAPTURE_FRAME_SAMPLES)

    while (
      liveAudioActive.get()
      && !Thread.currentThread().isInterrupted
    ) {
      val sampleCount =
        try {
          record.read(
            samples,
            0,
            samples.size,
            AudioRecord.READ_BLOCKING
          )
        } catch (_: Throwable) {
          break
        }

      if (sampleCount <= 0) {
        if (!liveAudioActive.get()) {
          break
        }

        continue
      }

      if (liveMuted) {
        continue
      }

      val bytes =
        ByteArray(
          sampleCount
            * PCM16_BYTES_PER_SAMPLE
        )

      for (index in 0 until sampleCount) {
        val value =
          samples[index].toInt()

        val offset =
          index * PCM16_BYTES_PER_SAMPLE

        bytes[offset] =
          (value and 0xff).toByte()

        bytes[offset + 1] =
          ((value ushr 8) and 0xff)
            .toByte()
      }

      val encoded =
        Base64.encodeToString(
          bytes,
          Base64.NO_WRAP
        )

      if (
        liveAudioActive.get()
        && !liveMuted
      ) {
        emitEvent(
          "onLiveAudioChunk",
          mapOf("data" to encoded)
        )
      }
    }
  }

  private fun playLiveAudio(
    encoded: String,
    sampleRate: Double
  ) {
    if (!liveAudioActive.get()) {
      throw IllegalStateException(
        "Realtime audio is not active."
      )
    }

    val roundedRate =
      sampleRate.toInt()

    if (
      !sampleRate.isFinite()
      || roundedRate < 8_000
      || roundedRate > 96_000
    ) {
      throw IllegalArgumentException(
        "Realtime playback sample rate is invalid."
      )
    }

    val rawBytes =
      Base64.decode(
        encoded,
        Base64.DEFAULT
      )

    if (
      rawBytes.size < PCM16_BYTES_PER_SAMPLE
      || rawBytes.size % PCM16_BYTES_PER_SAMPLE != 0
    ) {
      throw IllegalArgumentException(
        "Realtime playback PCM is invalid."
      )
    }

    val outputBytes =
      if (liveCellphoneEffect) {
        synchronized(dspLock) {
          cellphoneProcessor.processPcm16(rawBytes, sampleRate)
        }
      } else {
        rawBytes
      }

    ensurePlaybackWorkerStarted()
    playbackQueue.offer(
      PlaybackCommand.AudioChunk(
        epoch = playbackEpoch.get(),
        bytes = outputBytes,
        sampleRate = roundedRate
      )
    )
  }

  @Synchronized
  private fun ensurePlaybackWorkerStarted() {
    val existing = playbackWorkerThread
    if (existing != null && existing.isAlive) {
      return
    }

    val thread = Thread(
      { playbackWorkerLoop() },
      "ForefeltLiveAudioPlayback"
    )
    playbackWorkerThread = thread
    thread.start()
  }

  @Synchronized
  private fun shutdownPlaybackWorker() {
    playbackEpoch.incrementAndGet()
    playbackQueue.clear()
    playbackQueue.offer(PlaybackCommand.Shutdown)
    playbackWorkerThread?.interrupt()
    playbackWorkerThread = null
  }

  private fun playbackWorkerLoop() {
    var currentSampleRate = 0
    var playbackStarted = false
    val pendingChunks = mutableListOf<ByteArray>()
    var pendingBytes = 0
    var framesWrittenForTurn = 0L
    var headBaselineForTurn = 0L

    fun releaseTrack() {
      val track = synchronized(trackRefLock) {
        val current = activeAudioTrack
        activeAudioTrack = null
        current
      }
      if (track != null) {
        runCatching { track.pause() }
        runCatching { track.flush() }
        runCatching { track.stop() }
        runCatching { track.release() }
      }
    }

    fun resetState() {
      pendingChunks.clear()
      pendingBytes = 0
      playbackStarted = false
      currentSampleRate = 0
      framesWrittenForTurn = 0L
      headBaselineForTurn = 0L
      releaseTrack()
    }

    fun ensureTrack(sampleRate: Int): AudioTrack? {
      val existing = synchronized(trackRefLock) { activeAudioTrack }
      if (
        existing != null
        && existing.state == AudioTrack.STATE_INITIALIZED
        && currentSampleRate == sampleRate
      ) {
        return existing
      }

      releaseTrack()
      currentSampleRate = sampleRate

      val minBufferBytes = AudioTrack.getMinBufferSize(
        sampleRate,
        AudioFormat.CHANNEL_OUT_MONO,
        AudioFormat.ENCODING_PCM_16BIT
      )
      if (minBufferBytes <= 0) return null

      val trackBufferBytes = max(
        minBufferBytes * 2,
        (sampleRate * PCM16_BYTES_PER_SAMPLE * 0.5).toInt()
      )

      val track = AudioTrack.Builder()
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        .setAudioFormat(
          AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(sampleRate)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build()
        )
        .setTransferMode(AudioTrack.MODE_STREAM)
        .setBufferSizeInBytes(trackBufferBytes)
        .build()

      if (track.state != AudioTrack.STATE_INITIALIZED) {
        track.release()
        return null
      }

      synchronized(trackRefLock) {
        activeAudioTrack = track
      }
      framesWrittenForTurn = 0L
      headBaselineForTurn = 0L
      return track
    }

    fun writeChunk(track: AudioTrack, bytes: ByteArray, epoch: Int) {
      var offset = 0
      while (
        offset < bytes.size
        && liveAudioActive.get()
        && playbackEpoch.get() == epoch
      ) {
        val written = try {
          track.write(
            bytes,
            offset,
            bytes.size - offset,
            AudioTrack.WRITE_BLOCKING
          )
        } catch (_: Throwable) {
          break
        }
        if (written <= 0) break
        offset += written
        framesWrittenForTurn += (written / PCM16_BYTES_PER_SAMPLE).toLong()
      }
    }

    fun startTrackAndDrainPrimed(sampleRate: Int, epoch: Int) {
      val track = ensureTrack(sampleRate) ?: return
      headBaselineForTurn = (track.playbackHeadPosition.toLong() and 0xffffffffL)
      framesWrittenForTurn = 0L
      if (track.playState != AudioTrack.PLAYSTATE_PLAYING) {
        track.play()
      }
      playbackStarted = true
      emitEvent("onLiveAudioState", mapOf("state" to "speaking"))

      val chunks = pendingChunks.toList()
      pendingChunks.clear()
      pendingBytes = 0
      for (chunk in chunks) {
        if (playbackEpoch.get() != epoch || !liveAudioActive.get()) break
        writeChunk(track, chunk, epoch)
      }
    }

    while (!Thread.currentThread().isInterrupted) {
      val command = try {
        playbackQueue.take()
      } catch (_: InterruptedException) {
        break
      }

      when (command) {
        is PlaybackCommand.Shutdown -> {
          resetState()
          break
        }

        is PlaybackCommand.Reset -> {
          resetState()
        }

        is PlaybackCommand.AudioChunk -> {
          if (!liveAudioActive.get() || command.epoch != playbackEpoch.get()) {
            continue
          }

          if (currentSampleRate != 0 && currentSampleRate != command.sampleRate) {
            resetState()
          }
          currentSampleRate = command.sampleRate

          if (!playbackStarted) {
            pendingChunks.add(command.bytes)
            pendingBytes += command.bytes.size

            val primeBytes = (
              command.sampleRate
                * PCM16_BYTES_PER_SAMPLE
                * PLAYBACK_PRIME_SECONDS
              ).toInt()

            if (pendingBytes >= primeBytes) {
              startTrackAndDrainPrimed(command.sampleRate, command.epoch)
            }
          } else {
            val track = ensureTrack(command.sampleRate) ?: continue
            if (track.playState != AudioTrack.PLAYSTATE_PLAYING) {
              track.play()
            }
            writeChunk(track, command.bytes, command.epoch)
          }
        }

        is PlaybackCommand.FlushTurn -> {
          if (!liveAudioActive.get() || command.epoch != playbackEpoch.get()) {
            continue
          }

          if (!playbackStarted && pendingChunks.isNotEmpty() && currentSampleRate > 0) {
            startTrackAndDrainPrimed(currentSampleRate, command.epoch)
          }

          val track = synchronized(trackRefLock) { activeAudioTrack }
          if (playbackStarted && track != null && currentSampleRate > 0) {
            val targetHead = headBaselineForTurn + framesWrittenForTurn
            val drainStartMs = System.currentTimeMillis()
            val maxDrainMs = max(600L, min(6_000L, (framesWrittenForTurn * 1000L) / currentSampleRate + 500L))

            while (
              liveAudioActive.get()
              && playbackEpoch.get() == command.epoch
              && playbackQueue.isEmpty()
            ) {
              val currentHead = (track.playbackHeadPosition.toLong() and 0xffffffffL)
              if (currentHead + 120L >= targetHead) break
              if (System.currentTimeMillis() - drainStartMs >= maxDrainMs) break
              try {
                Thread.sleep(25L)
              } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                break
              }
            }
          }

          if (liveAudioActive.get() && playbackEpoch.get() == command.epoch && playbackQueue.isEmpty()) {
            playbackStarted = false
            pendingChunks.clear()
            pendingBytes = 0
            framesWrittenForTurn = 0L
            synchronized(trackRefLock) { activeAudioTrack }?.let { t ->
              headBaselineForTurn = (t.playbackHeadPosition.toLong() and 0xffffffffL)
            }
            emitEvent("onLiveAudioState", mapOf("state" to "playback_idle"))
          }
        }
      }
    }

    resetState()
  }

  private fun resetLivePlayback() {
    playbackEpoch.incrementAndGet()
    playbackQueue.clear()
    synchronized(dspLock) {
      cellphoneProcessor.reset()
    }
    synchronized(trackRefLock) {
      activeAudioTrack?.let { track ->
        runCatching { track.pause() }
        runCatching { track.flush() }
      }
    }
    playbackQueue.offer(PlaybackCommand.Reset)
  }

  private fun stopLiveAudioInternal(
    emitStopped: Boolean
  ) {
    val wasBackgroundCall = liveBackgroundCall
    liveAudioActive.set(false)
    liveMuted = false
    liveProximityEnabled = false
    liveCellphoneEffect = false
    liveBackgroundCall = false

    releaseProximityWakeLock()
    releaseCpuWakeLock()

    if (wasBackgroundCall || ForefeltCallBridge.callbacks === this) {
      if (ForefeltCallBridge.callbacks === this) {
        ForefeltCallBridge.callbacks = null
      }
      ForefeltCallBridge.resetMetadata()
      runCatching { ForefeltCallForegroundService.stop(context) }
    }

    val record = audioRecord
    audioRecord = null

    runCatching { record?.stop() }
    runCatching { record?.release() }

    runCatching { acousticEchoCanceler?.release() }
    acousticEchoCanceler = null

    runCatching { noiseSuppressor?.release() }
    noiseSuppressor = null

    captureThread?.interrupt()
    captureThread = null

    resetLivePlayback()
    restoreCommunicationAudio()

    if (emitStopped) {
      emitEvent(
        "onLiveAudioState",
        mapOf("state" to "stopped")
      )
    }
  }

  private fun configureCommunicationAudio() {
    val manager =
      context.getSystemService(
        Context.AUDIO_SERVICE
      ) as AudioManager

    if (previousAudioMode == null) {
      previousAudioMode = manager.mode
    }

    if (previousSpeakerphoneOn == null) {
      @Suppress("DEPRECATION")
      previousSpeakerphoneOn = manager.isSpeakerphoneOn
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        .build()
      audioFocusRequest = focusRequest
      runCatching { manager.requestAudioFocus(focusRequest) }
    }

    manager.mode = AudioManager.MODE_IN_COMMUNICATION
    applyCommunicationRoute(liveSpeakerOn)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      unregisterAudioDeviceCallback(manager)
      val callback = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
          if (!liveAudioActive.get()) return
          if (!liveSpeakerOn) {
            applyCommunicationRoute(false)
          }
          updateProximityMonitoring()
          emitCurrentRoute()
        }

        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
          if (!liveAudioActive.get()) return
          applyCommunicationRoute(liveSpeakerOn)
          updateProximityMonitoring()
          emitCurrentRoute()
        }
      }
      audioDeviceCallback = callback
      runCatching {
        manager.registerAudioDeviceCallback(callback, Handler(Looper.getMainLooper()))
      }
    }
  }

  private fun applyCommunicationRoute(speakerOn: Boolean) {
    val manager =
      context.getSystemService(
        Context.AUDIO_SERVICE
      ) as AudioManager

    var resolved = if (speakerOn) "speaker" else "earpiece"

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val devices = manager.availableCommunicationDevices
      val target = if (speakerOn) {
        devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
      } else {
        devices.firstOrNull {
          it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
            || it.type == AudioDeviceInfo.TYPE_BLE_HEADSET
            || it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET
            || it.type == AudioDeviceInfo.TYPE_USB_HEADSET
        } ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
      }

      if (target != null) {
        resolved = when (target.type) {
          AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
          AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
          AudioDeviceInfo.TYPE_BLE_HEADSET -> "bluetooth"
          AudioDeviceInfo.TYPE_WIRED_HEADSET,
          AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
          AudioDeviceInfo.TYPE_USB_HEADSET -> "headphones"
          else -> "earpiece"
        }
        runCatching { manager.setCommunicationDevice(target) }
      } else {
        runCatching { manager.clearCommunicationDevice() }
      }
    }

    liveResolvedRoute = resolved

    @Suppress("DEPRECATION")
    runCatching {
      manager.isSpeakerphoneOn = speakerOn
    }
  }

  private fun currentRouteInfo(): Pair<Boolean, String> {
    return Pair(liveSpeakerOn, liveResolvedRoute)
  }

  private fun emitCurrentRoute() {
    val (speakerOn, route) = currentRouteInfo()
    if (liveBackgroundCall) {
      ForefeltCallBridge.speakerOn = speakerOn
      ForefeltCallBridge.audioRoute = route
      runCatching { ForefeltCallForegroundService.refreshNotification(context) }
    }
    emitEvent(
      "onLiveAudioRouteChange",
      mapOf(
        "speakerOn" to speakerOn,
        "route" to route
      )
    )
  }

  override fun onNotificationToggleMute() {
    if (!liveAudioActive.get()) return
    val nextMuted = !liveMuted
    liveMuted = nextMuted
    ForefeltCallBridge.muted = nextMuted
    emitEvent(
      "onLiveAudioState",
      mapOf("state" to if (nextMuted) "muted" else "listening")
    )
    emitEvent(
      "onLiveCallControl",
      mapOf(
        "action" to "toggle_mute",
        "muted" to nextMuted
      )
    )
  }

  override fun onNotificationToggleSpeaker() {
    if (!liveAudioActive.get()) return
    val nextSpeaker = !liveSpeakerOn
    liveSpeakerOn = nextSpeaker
    applyCommunicationRoute(nextSpeaker)
    updateProximityMonitoring()
    ForefeltCallBridge.speakerOn = liveSpeakerOn
    ForefeltCallBridge.audioRoute = liveResolvedRoute
    emitCurrentRoute()
    emitEvent(
      "onLiveCallControl",
      mapOf(
        "action" to "toggle_speaker",
        "speakerOn" to liveSpeakerOn,
        "route" to liveResolvedRoute
      )
    )
  }

  override fun onNotificationEndCall() {
    emitEvent(
      "onLiveCallControl",
      mapOf("action" to "end")
    )
    stopLiveAudioInternal(emitStopped = true)
  }

  @SuppressLint("WakelockTimeout")
  private fun acquireCpuWakeLock() {
    synchronized(proximityLock) {
      val existing = cpuWakeLock
      if (existing != null && existing.isHeld) return
      val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
      runCatching {
        val wakeLock = powerManager.newWakeLock(
          PowerManager.PARTIAL_WAKE_LOCK,
          "Forefelt:VoiceCallCpu"
        )
        wakeLock.setReferenceCounted(false)
        wakeLock.acquire(30 * 60 * 1000L)
        cpuWakeLock = wakeLock
      }
    }
  }

  private fun releaseCpuWakeLock() {
    synchronized(proximityLock) {
      cpuWakeLock?.let { lock ->
        runCatching {
          if (lock.isHeld) {
            lock.release()
          }
        }
      }
      cpuWakeLock = null
    }
  }

  @SuppressLint("WakelockTimeout")
  private fun updateProximityMonitoring() {
    val (_, route) = currentRouteInfo()
    val shouldMonitor =
      liveAudioActive.get() && liveProximityEnabled && !liveSpeakerOn && route == "earpiece"

    synchronized(proximityLock) {
      if (shouldMonitor) {
        val existing = proximityWakeLock
        if (existing != null && existing.isHeld) {
          return
        }
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
        if (powerManager.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
          runCatching {
            val wakeLock = powerManager.newWakeLock(
              PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK,
              "Forefelt:VoiceCallProximity"
            )
            wakeLock.setReferenceCounted(false)
            wakeLock.acquire(30 * 60 * 1000L)
            proximityWakeLock = wakeLock
          }
        }
      } else {
        releaseProximityWakeLockLocked()
      }
    }
  }

  private fun releaseProximityWakeLock() {
    synchronized(proximityLock) {
      releaseProximityWakeLockLocked()
    }
  }

  private fun releaseProximityWakeLockLocked() {
    proximityWakeLock?.let { lock ->
      runCatching {
        if (lock.isHeld) {
          lock.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY)
        }
      }
    }
    proximityWakeLock = null
  }

  private fun unregisterAudioDeviceCallback(manager: AudioManager) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      audioDeviceCallback?.let { callback ->
        runCatching { manager.unregisterAudioDeviceCallback(callback) }
      }
      audioDeviceCallback = null
    }
  }

  private fun restoreCommunicationAudio() {
    val manager =
      context.getSystemService(
        Context.AUDIO_SERVICE
      ) as AudioManager

    unregisterAudioDeviceCallback(manager)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      runCatching { manager.clearCommunicationDevice() }
    }

    previousAudioMode?.let {
      runCatching { manager.mode = it }
    }

    previousSpeakerphoneOn?.let {
      @Suppress("DEPRECATION")
      runCatching { manager.isSpeakerphoneOn = it }
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      audioFocusRequest?.let { req ->
        runCatching { manager.abandonAudioFocusRequest(req) }
      }
      audioFocusRequest = null
    }

    previousAudioMode = null
    previousSpeakerphoneOn = null
  }

  private fun emitEvent(
    name: String,
    body: Map<String, Any?>
  ) {
    sendEvent(
      name,
      body
    )
  }

  private fun startVoiceNoteRecording() {
    if (!hasMicrophonePermission()) {
      throw SecurityException("Microphone permission is required.")
    }
    stopVoiceNotePlaybackInternal(emitIdle = true)
    cancelVoiceNoteRecordingInternal()

    val file = File(context.cacheDir, "forefelt-vn-${UUID.randomUUID()}.m4a")
    val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      MediaRecorder(context)
    } else {
      @Suppress("DEPRECATION")
      MediaRecorder()
    }

    recorder.apply {
      setAudioSource(MediaRecorder.AudioSource.MIC)
      setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
      setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
      setAudioSamplingRate(44_100)
      setAudioEncodingBitRate(64_000)
      setAudioChannels(1)
      setMaxDuration(120_000)
      setOutputFile(file.absolutePath)
      prepare()
      start()
    }

    synchronized(voiceNoteLock) {
      voiceNoteRecorder = recorder
      voiceNoteFile = file
      voiceNoteStartedAtMs = System.currentTimeMillis()
    }

    val meterRunnable = object : Runnable {
      override fun run() {
        val activeRecorder: MediaRecorder?
        val startedAt: Long
        synchronized(voiceNoteLock) {
          activeRecorder = voiceNoteRecorder
          startedAt = voiceNoteStartedAtMs
        }
        if (activeRecorder == null) return

        val amp = runCatching { activeRecorder.maxAmplitude }.getOrDefault(0)
        val normalized = min(1.0, max(0.0, (amp / 16_000.0).pow(0.62)))
        val durationMs = max(0L, System.currentTimeMillis() - startedAt)
        emitEvent(
          "onVoiceNoteMeter",
          mapOf(
            "level" to normalized,
            "durationMs" to durationMs.toDouble()
          )
        )
        voiceNoteHandler.postDelayed(this, 65L)
      }
    }

    synchronized(voiceNoteLock) {
      voiceNoteMeterRunnable = meterRunnable
    }
    voiceNoteHandler.postDelayed(meterRunnable, 65L)
  }

  private fun stopVoiceNoteRecording(): Map<String, Any> {
    val recorder: MediaRecorder?
    val file: File?
    val startedAt: Long
    val meterRunnable: Runnable?

    synchronized(voiceNoteLock) {
      recorder = voiceNoteRecorder
      file = voiceNoteFile
      startedAt = voiceNoteStartedAtMs
      meterRunnable = voiceNoteMeterRunnable
      voiceNoteRecorder = null
      voiceNoteFile = null
      voiceNoteStartedAtMs = 0L
      voiceNoteMeterRunnable = null
    }

    meterRunnable?.let { voiceNoteHandler.removeCallbacks(it) }

    if (recorder == null || file == null) {
      throw IllegalStateException("No voice note is currently recording.")
    }

    val durationMs = max(0L, System.currentTimeMillis() - startedAt).toInt()
    val stopped = runCatching { recorder.stop() }.isSuccess
    runCatching { recorder.reset() }
    runCatching { recorder.release() }

    if (!stopped || !file.exists() || file.length() <= 0L || durationMs < 250) {
      runCatching { file.delete() }
      throw IllegalStateException("Voice note was too short.")
    }

    return mapOf(
      "uri" to "file://${file.absolutePath}",
      "mimeType" to "audio/mp4",
      "byteSize" to file.length().toInt(),
      "durationMs" to durationMs
    )
  }

  private fun cancelVoiceNoteRecordingInternal() {
    val recorder: MediaRecorder?
    val file: File?
    val meterRunnable: Runnable?

    synchronized(voiceNoteLock) {
      recorder = voiceNoteRecorder
      file = voiceNoteFile
      meterRunnable = voiceNoteMeterRunnable
      voiceNoteRecorder = null
      voiceNoteFile = null
      voiceNoteStartedAtMs = 0L
      voiceNoteMeterRunnable = null
    }

    meterRunnable?.let { voiceNoteHandler.removeCallbacks(it) }
    recorder?.let { active ->
      runCatching { active.stop() }
      runCatching { active.reset() }
      runCatching { active.release() }
    }
    file?.let { temp ->
      runCatching { if (temp.exists()) temp.delete() }
    }
  }

  private fun playVoiceNote(id: String, uri: String) {
    synchronized(voiceNoteLock) {
      val existing = voiceNotePlayer
      if (existing != null && voiceNotePlayingId == id && voiceNotePlayingUri == uri && voiceNotePlayerPrepared) {
        if (!existing.isPlaying) {
          existing.start()
          startVoiceNoteProgressLoopLocked()
          emitVoiceNotePlaybackSnapshotLocked(playing = true, finished = false)
        }
        return
      }
    }

    stopVoiceNotePlaybackInternal(emitIdle = true)

    val player = MediaPlayer().apply {
      setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build()
      )
      setDataSource(uri)
      setOnPreparedListener { ready ->
        synchronized(voiceNoteLock) {
          if (voiceNotePlayer !== ready) {
            runCatching { ready.release() }
            return@synchronized
          }
          voiceNotePlayerPrepared = true
          ready.start()
          startVoiceNoteProgressLoopLocked()
          emitVoiceNotePlaybackSnapshotLocked(playing = true, finished = false)
        }
      }
      setOnCompletionListener { done ->
        synchronized(voiceNoteLock) {
          if (voiceNotePlayer !== done) return@synchronized
          stopVoiceNoteProgressLoopLocked()
          val finishedId = voiceNotePlayingId ?: id
          val totalDuration = max(0, runCatching { done.duration }.getOrDefault(0))
          runCatching { done.seekTo(0) }
          emitEvent(
            "onVoiceNotePlayback",
            mapOf(
              "id" to finishedId,
              "playing" to false,
              "positionMs" to 0,
              "durationMs" to totalDuration,
              "finished" to true
            )
          )
        }
      }
      setOnErrorListener { failed, _, _ ->
        synchronized(voiceNoteLock) {
          if (voiceNotePlayer === failed) {
            stopVoiceNotePlaybackLocked(emitIdle = true)
          }
        }
        true
      }
    }

    synchronized(voiceNoteLock) {
      voiceNotePlayer = player
      voiceNotePlayingId = id
      voiceNotePlayingUri = uri
      voiceNotePlayerPrepared = false
    }
    player.prepareAsync()
  }

  private fun pauseVoiceNotePlayback() {
    synchronized(voiceNoteLock) {
      val player = voiceNotePlayer ?: return
      if (voiceNotePlayerPrepared && player.isPlaying) {
        runCatching { player.pause() }
      }
      stopVoiceNoteProgressLoopLocked()
      emitVoiceNotePlaybackSnapshotLocked(playing = false, finished = false)
    }
  }

  private fun seekVoiceNotePlayback(positionMs: Int) {
    synchronized(voiceNoteLock) {
      val player = voiceNotePlayer ?: return
      if (!voiceNotePlayerPrepared) return
      val duration = max(0, runCatching { player.duration }.getOrDefault(0))
      val clamped = max(0, min(positionMs, duration))
      runCatching { player.seekTo(clamped) }
      emitEvent(
        "onVoiceNotePlayback",
        mapOf(
          "id" to (voiceNotePlayingId ?: ""),
          "playing" to runCatching { player.isPlaying }.getOrDefault(false),
          "positionMs" to clamped,
          "durationMs" to duration,
          "finished" to false
        )
      )
    }
  }

  private fun stopVoiceNotePlaybackInternal(emitIdle: Boolean) {
    synchronized(voiceNoteLock) {
      stopVoiceNotePlaybackLocked(emitIdle)
    }
  }

  private fun stopVoiceNotePlaybackLocked(emitIdle: Boolean) {
    stopVoiceNoteProgressLoopLocked()
    val previousId = voiceNotePlayingId
    val player = voiceNotePlayer
    val previousDuration = if (player != null && voiceNotePlayerPrepared) {
      max(0, runCatching { player.duration }.getOrDefault(0))
    } else {
      0
    }
    voiceNotePlayer = null
    voiceNotePlayingId = null
    voiceNotePlayingUri = null
    voiceNotePlayerPrepared = false

    player?.let { active ->
      runCatching { if (active.isPlaying) active.stop() }
      runCatching { active.reset() }
      runCatching { active.release() }
    }

    if (emitIdle && previousId != null) {
      emitEvent(
        "onVoiceNotePlayback",
        mapOf(
          "id" to previousId,
          "playing" to false,
          "positionMs" to 0,
          "durationMs" to previousDuration,
          "finished" to false
        )
      )
    }
  }

  private fun startVoiceNoteProgressLoopLocked() {
    stopVoiceNoteProgressLoopLocked()
    val runnable = object : Runnable {
      override fun run() {
        synchronized(voiceNoteLock) {
          val player = voiceNotePlayer ?: return
          if (!voiceNotePlayerPrepared || !runCatching { player.isPlaying }.getOrDefault(false)) {
            return
          }
          emitVoiceNotePlaybackSnapshotLocked(playing = true, finished = false)
          voiceNoteHandler.postDelayed(this, 80L)
        }
      }
    }
    voiceNoteProgressRunnable = runnable
    voiceNoteHandler.postDelayed(runnable, 80L)
  }

  private fun stopVoiceNoteProgressLoopLocked() {
    voiceNoteProgressRunnable?.let { voiceNoteHandler.removeCallbacks(it) }
    voiceNoteProgressRunnable = null
  }

  private fun emitVoiceNotePlaybackSnapshotLocked(playing: Boolean, finished: Boolean) {
    val player = voiceNotePlayer ?: return
    val id = voiceNotePlayingId ?: return
    val position = if (voiceNotePlayerPrepared) max(0, runCatching { player.currentPosition }.getOrDefault(0)) else 0
    val duration = if (voiceNotePlayerPrepared) max(0, runCatching { player.duration }.getOrDefault(0)) else 0
    emitEvent(
      "onVoiceNotePlayback",
      mapOf(
        "id" to id,
        "playing" to playing,
        "positionMs" to position,
        "durationMs" to duration,
        "finished" to finished
      )
    )
  }

  companion object {
    private const val CAPTURE_SAMPLE_RATE = 16_000
    private const val CAPTURE_FRAME_SAMPLES = 640
    private const val PCM16_BYTES_PER_SAMPLE = 2
    private const val PLAYBACK_PRIME_SECONDS = 0.12
  }
}
