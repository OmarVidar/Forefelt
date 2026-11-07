package expo.modules.forefeltspeech

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max

class ForefeltSpeechModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val liveAudioActive = AtomicBoolean(false)

  @Volatile
  private var liveMuted = false

  private var audioRecord: AudioRecord? = null
  private var acousticEchoCanceler: AcousticEchoCanceler? = null
  private var captureThread: Thread? = null

  private val playbackLock = Any()
  private val playbackExecutor = Executors.newSingleThreadExecutor()

  private var audioTrack: AudioTrack? = null
  private var playbackSampleRate = 0
  private var playbackStarted = false
  private val pendingPlayback = mutableListOf<ByteArray>()
  private var pendingPlaybackBytes = 0

  private var previousAudioMode: Int? = null
  private var previousSpeakerphoneOn: Boolean? = null

  override fun definition() = ModuleDefinition {
    Name("ForefeltSpeech")

    Events(
      "onTranscription",
      "onSpeechState",
      "onSpeechError",
      "onLiveAudioChunk",
      "onLiveAudioState"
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

    AsyncFunction("startLiveAudioAsync") { promise: Promise ->
      try {
        startLiveAudio()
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

      emitEvent(
        "onLiveAudioState",
        mapOf(
          "state" to if (muted) "muted" else "listening"
        )
      )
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

    AsyncFunction("stopLivePlaybackAsync") {
      resetLivePlayback()
    }

    AsyncFunction("stopLiveAudioAsync") {
      stopLiveAudioInternal(emitStopped = true)
    }

    OnDestroy {
      stopLiveAudioInternal(emitStopped = false)
      playbackExecutor.shutdownNow()
    }
  }

  private fun hasMicrophonePermission(): Boolean {
    return context.checkSelfPermission(
      Manifest.permission.RECORD_AUDIO
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun startLiveAudio() {
    if (!hasMicrophonePermission()) {
      throw SecurityException(
        "Microphone permission is required."
      )
    }

    stopLiveAudioInternal(emitStopped = false)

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

    liveMuted = false
    audioRecord = record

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

    val bytes =
      Base64.decode(
        encoded,
        Base64.DEFAULT
      )

    if (
      bytes.size < PCM16_BYTES_PER_SAMPLE
      || bytes.size % PCM16_BYTES_PER_SAMPLE != 0
    ) {
      throw IllegalArgumentException(
        "Realtime playback PCM is invalid."
      )
    }

    synchronized(playbackLock) {
      if (
        playbackSampleRate != 0
        && playbackSampleRate != roundedRate
      ) {
        resetLivePlaybackLocked()
      }

      playbackSampleRate =
        roundedRate

      if (!playbackStarted) {
        pendingPlayback.add(bytes)
        pendingPlaybackBytes +=
          bytes.size

        val primeBytes =
          (
            roundedRate
              * PCM16_BYTES_PER_SAMPLE
              * PLAYBACK_PRIME_SECONDS
          ).toInt()

        if (
          pendingPlaybackBytes
          < primeBytes
        ) {
          return
        }

        val primedChunks =
          pendingPlayback.toList()

        pendingPlayback.clear()
        pendingPlaybackBytes = 0

        val track =
          ensureAudioTrackLocked(
            roundedRate
          )

        track.play()
        playbackStarted = true

        primedChunks.forEach { chunk ->
          enqueuePlaybackWrite(
            chunk,
            roundedRate
          )
        }

        return
      }

      ensureAudioTrackLocked(
        roundedRate
      )

      enqueuePlaybackWrite(
        bytes,
        roundedRate
      )
    }
  }

  private fun ensureAudioTrackLocked(
    sampleRate: Int
  ): AudioTrack {
    val existing =
      audioTrack

    if (
      existing != null
      && existing.state
        == AudioTrack.STATE_INITIALIZED
      && playbackSampleRate
        == sampleRate
    ) {
      return existing
    }

    resetAudioTrackOnlyLocked()

    val minBufferBytes =
      AudioTrack.getMinBufferSize(
        sampleRate,
        AudioFormat.CHANNEL_OUT_MONO,
        AudioFormat.ENCODING_PCM_16BIT
      )

    if (minBufferBytes <= 0) {
      throw IllegalStateException(
        "Android did not provide a usable playback buffer."
      )
    }

    val trackBufferBytes =
      max(
        minBufferBytes * 2,
        (
          sampleRate
            * PCM16_BYTES_PER_SAMPLE
            * 0.5
        ).toInt()
      )

    val track =
      AudioTrack.Builder()
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(
              AudioAttributes.USAGE_VOICE_COMMUNICATION
            )
            .setContentType(
              AudioAttributes.CONTENT_TYPE_SPEECH
            )
            .build()
        )
        .setAudioFormat(
          AudioFormat.Builder()
            .setEncoding(
              AudioFormat.ENCODING_PCM_16BIT
            )
            .setSampleRate(
              sampleRate
            )
            .setChannelMask(
              AudioFormat.CHANNEL_OUT_MONO
            )
            .build()
        )
        .setTransferMode(
          AudioTrack.MODE_STREAM
        )
        .setBufferSizeInBytes(
          trackBufferBytes
        )
        .build()

    if (
      track.state
      != AudioTrack.STATE_INITIALIZED
    ) {
      track.release()

      throw IllegalStateException(
        "Android speaker initialization failed."
      )
    }

    audioTrack = track

    return track
  }

  private fun enqueuePlaybackWrite(
    bytes: ByteArray,
    sampleRate: Int
  ) {
    playbackExecutor.execute {
      synchronized(playbackLock) {
        if (
          !liveAudioActive.get()
          || !playbackStarted
          || playbackSampleRate
            != sampleRate
        ) {
          return@synchronized
        }

        val track =
          audioTrack
            ?: return@synchronized

        var offset = 0

        while (
          offset < bytes.size
          && liveAudioActive.get()
          && playbackStarted
          && playbackSampleRate
            == sampleRate
        ) {
          val written =
            try {
              track.write(
                bytes,
                offset,
                bytes.size - offset,
                AudioTrack.WRITE_BLOCKING
              )
            } catch (_: Throwable) {
              break
            }

          if (written <= 0) {
            break
          }

          offset += written
        }
      }
    }
  }

  private fun resetLivePlayback() {
    synchronized(playbackLock) {
      resetLivePlaybackLocked()
    }
  }

  private fun resetLivePlaybackLocked() {
    pendingPlayback.clear()
    pendingPlaybackBytes = 0
    playbackStarted = false
    playbackSampleRate = 0

    resetAudioTrackOnlyLocked()
  }

  private fun resetAudioTrackOnlyLocked() {
    val track =
      audioTrack

    audioTrack = null

    if (track != null) {
      runCatching {
        track.pause()
      }

      runCatching {
        track.flush()
      }

      runCatching {
        track.stop()
      }

      runCatching {
        track.release()
      }
    }
  }

  private fun stopLiveAudioInternal(
    emitStopped: Boolean
  ) {
    liveAudioActive.set(false)
    liveMuted = false

    val record =
      audioRecord

    audioRecord = null

    runCatching {
      record?.stop()
    }

    runCatching {
      record?.release()
    }

    runCatching {
      acousticEchoCanceler?.release()
    }

    acousticEchoCanceler = null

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
      previousAudioMode =
        manager.mode
    }

    if (previousSpeakerphoneOn == null) {
      @Suppress("DEPRECATION")
      previousSpeakerphoneOn =
        manager.isSpeakerphoneOn
    }

    manager.mode =
      AudioManager.MODE_IN_COMMUNICATION

    @Suppress("DEPRECATION")
    run {
      manager.isSpeakerphoneOn = true
    }
  }

  private fun restoreCommunicationAudio() {
    val manager =
      context.getSystemService(
        Context.AUDIO_SERVICE
      ) as AudioManager

    previousAudioMode?.let {
      runCatching {
        manager.mode = it
      }
    }

    previousSpeakerphoneOn?.let {
      @Suppress("DEPRECATION")
      runCatching {
        manager.isSpeakerphoneOn = it
      }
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

  companion object {
    private const val CAPTURE_SAMPLE_RATE =
      16_000

    private const val CAPTURE_FRAME_SAMPLES =
      640

    private const val PCM16_BYTES_PER_SAMPLE =
      2

    private const val PLAYBACK_PRIME_SECONDS =
      0.12
  }
}
