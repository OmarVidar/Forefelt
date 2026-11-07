import AVFoundation
import ExpoModulesCore
import Speech

private enum ForefeltSpeechError: Error {
  case recognizerUnavailable
  case onDeviceRecognitionUnavailable
  case invalidAudioFormat
}

public final class ForefeltSpeechModule: Module {
  private let audioEngine = AVAudioEngine()
  private let audioQueue = DispatchQueue(label: "com.forefelt.audio", qos: .userInitiated)
  private let livePlayer = AVAudioPlayerNode()

  private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
  private var recognitionTask: SFSpeechRecognitionTask?

  private var hasInputTap = false
  private var hasLiveInputTap = false

  private var liveAudioActive = false
  private var liveMuted = false
  private var liveInputConverter: AVAudioConverter?

  private var livePlaybackStarted = false
  private var livePlaybackPrimedFrames: AVAudioFrameCount = 0

  // 120 ms of Gemini audio at 24 kHz.
  // This provides a small jitter buffer before playback starts.
  private let livePlaybackPrimeFrames: AVAudioFrameCount = 2_880

  public func definition() -> ModuleDefinition {
    Name("ForefeltSpeech")

    Events(
      "onTranscription",
      "onSpeechState",
      "onSpeechError",
      "onLiveAudioChunk",
      "onLiveAudioState"
    )

    AsyncFunction("requestPermissionsAsync") { (promise: Promise) in
      SFSpeechRecognizer.requestAuthorization { speechStatus in
        AVAudioSession.sharedInstance().requestRecordPermission { microphoneGranted in
          promise.resolve([
            "speech": Self.authorizationName(speechStatus),
            "microphone": microphoneGranted
          ])
        }
      }
    }

    AsyncFunction("requestMicrophonePermissionAsync") { (promise: Promise) in
      AVAudioSession.sharedInstance().requestRecordPermission { granted in
        promise.resolve(granted)
      }
    }

    AsyncFunction("startAsync") { (localeIdentifier: String?, promise: Promise) in
      self.audioQueue.async {
        do {
          try self.start(localeIdentifier: localeIdentifier)
          promise.resolve(nil)
        } catch ForefeltSpeechError.onDeviceRecognitionUnavailable {
          promise.reject(
            "ERR_ON_DEVICE_UNAVAILABLE",
            "On-device speech recognition is unavailable for this language."
          )
        } catch ForefeltSpeechError.recognizerUnavailable {
          promise.reject(
            "ERR_RECOGNIZER_UNAVAILABLE",
            "Speech recognition is temporarily unavailable."
          )
        } catch ForefeltSpeechError.invalidAudioFormat {
          promise.reject(
            "ERR_AUDIO_FORMAT",
            "The microphone did not provide a usable audio format."
          )
        } catch {
          promise.reject(error)
        }
      }
    }

    AsyncFunction("stopAsync") { (promise: Promise) in
      self.audioQueue.async {
        self.finishAudioInput()
        self.recognitionRequest?.endAudio()
        self.sendEvent("onSpeechState", ["state": "processing"])
        promise.resolve(nil)
      }
    }

    AsyncFunction("cancelAsync") { (promise: Promise) in
      self.audioQueue.async {
        self.cancelRecognition()
        self.sendEvent("onSpeechState", ["state": "idle"])
        promise.resolve(nil)
      }
    }

    AsyncFunction("startLiveAudioAsync") { (promise: Promise) in
      self.audioQueue.async {
        do {
          try self.startLiveAudio()
          promise.resolve(nil)
        } catch {
          promise.reject(
            "ERR_LIVE_AUDIO",
            "Realtime audio could not start."
          )
        }
      }
    }

    AsyncFunction("setLiveMutedAsync") { (muted: Bool, promise: Promise) in
      self.audioQueue.async {
        self.liveMuted = muted

        self.sendEvent(
          "onLiveAudioState",
          ["state": muted ? "muted" : "listening"]
        )

        promise.resolve(nil)
      }
    }

    AsyncFunction("playLiveAudioAsync") {
      (data: String, sampleRate: Double, promise: Promise) in

      self.audioQueue.async {
        do {
          try self.playLiveAudio(
            data: data,
            sampleRate: sampleRate
          )

          promise.resolve(nil)
        } catch {
          promise.reject(
            "ERR_LIVE_PLAYBACK",
            "Realtime audio could not be played."
          )
        }
      }
    }

    AsyncFunction("stopLivePlaybackAsync") { (promise: Promise) in
      self.audioQueue.async {
        self.resetLivePlayback()
        promise.resolve(nil)
      }
    }

    AsyncFunction("stopLiveAudioAsync") { (promise: Promise) in
      self.audioQueue.async {
        self.stopLiveAudio()
        promise.resolve(nil)
      }
    }

    OnDestroy {
      self.audioQueue.async {
        self.cancelRecognition()
        self.stopLiveAudio()
      }
    }
  }

  // MARK: - On-device speech recognition

  private func start(localeIdentifier: String?) throws {
    stopLiveAudio()
    cancelRecognition()

    let locale =
      localeIdentifier.map(Locale.init(identifier:))
      ?? Locale.current

    guard
      let recognizer = SFSpeechRecognizer(locale: locale),
      recognizer.isAvailable
    else {
      throw ForefeltSpeechError.recognizerUnavailable
    }

    guard recognizer.supportsOnDeviceRecognition else {
      throw ForefeltSpeechError.onDeviceRecognitionUnavailable
    }

    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.requiresOnDeviceRecognition = true
    request.taskHint = .dictation

    recognitionRequest = request

    let audioSession = AVAudioSession.sharedInstance()

    try audioSession.setCategory(
      .record,
      mode: .measurement,
      options: [
        .duckOthers,
        .allowBluetoothHFP
      ]
    )

    try audioSession.setActive(
      true,
      options: .notifyOthersOnDeactivation
    )

    let inputNode = audioEngine.inputNode
    let format = inputNode.outputFormat(forBus: 0)

    guard
      format.sampleRate > 0,
      format.channelCount > 0
    else {
      throw ForefeltSpeechError.invalidAudioFormat
    }

    inputNode.installTap(
      onBus: 0,
      bufferSize: 1024,
      format: format
    ) { [weak request] buffer, _ in
      request?.append(buffer)
    }

    hasInputTap = true

    audioEngine.prepare()
    try audioEngine.start()

    sendEvent(
      "onSpeechState",
      ["state": "listening"]
    )

    recognitionTask = recognizer.recognitionTask(
      with: request
    ) { [weak self] result, error in
      guard let self else {
        return
      }

      self.audioQueue.async {
        if let result {
          self.sendEvent(
            "onTranscription",
            [
              "transcript": result.bestTranscription.formattedString,
              "isFinal": result.isFinal
            ]
          )

          if result.isFinal {
            self.finishRecognition()

            self.sendEvent(
              "onSpeechState",
              ["state": "idle"]
            )
          }
        }

        if let error {
          self.sendEvent(
            "onSpeechError",
            ["message": error.localizedDescription]
          )

          self.finishRecognition()

          self.sendEvent(
            "onSpeechState",
            ["state": "idle"]
          )
        }
      }
    }
  }

  private func finishAudioInput() {
    if audioEngine.isRunning {
      audioEngine.stop()
    }

    if hasInputTap {
      audioEngine.inputNode.removeTap(onBus: 0)
      hasInputTap = false
    }

    try? AVAudioSession.sharedInstance().setActive(
      false,
      options: .notifyOthersOnDeactivation
    )
  }

  private func finishRecognition() {
    finishAudioInput()
    recognitionTask = nil
    recognitionRequest = nil
  }

  private func cancelRecognition() {
    finishAudioInput()

    recognitionTask?.cancel()
    recognitionTask = nil
    recognitionRequest = nil
  }

  // MARK: - Gemini Live audio

  private func startLiveAudio() throws {
    cancelRecognition()
    stopLiveAudio()

    let audioSession = AVAudioSession.sharedInstance()

    #if targetEnvironment(simulator)
    // Simulator voice-processing I/O can expose a zero-Hz input device.
    let sessionMode: AVAudioSession.Mode = .default
    #else
    let sessionMode: AVAudioSession.Mode = .voiceChat
    #endif

    try audioSession.setCategory(
      .playAndRecord,
      mode: sessionMode,
      options: [
        .defaultToSpeaker,
        .allowBluetoothHFP
      ]
    )

    try audioSession.setPreferredIOBufferDuration(0.02)

    try audioSession.setActive(
      true,
      options: .notifyOthersOnDeactivation
    )

    let inputNode = audioEngine.inputNode

    #if !targetEnvironment(simulator)
    // Physical devices use echo cancellation to avoid hearing Gemini's output.
    try inputNode.setVoiceProcessingEnabled(true)
    #endif

    // Obtain the input format after configuring the device's audio path.
    let inputFormat = inputNode.outputFormat(forBus: 0)

    guard
      inputFormat.sampleRate > 0,
      inputFormat.channelCount > 0,

      let streamFormat = AVAudioFormat(
        commonFormat: .pcmFormatFloat32,
        sampleRate: 16_000,
        channels: 1,
        interleaved: false
      ),

      let converter = AVAudioConverter(
        from: inputFormat,
        to: streamFormat
      ),

      let playbackFormat = AVAudioFormat(
        standardFormatWithSampleRate: 24_000,
        channels: 1
      )
    else {
      throw ForefeltSpeechError.invalidAudioFormat
    }

    liveInputConverter = converter

    if !audioEngine.attachedNodes.contains(livePlayer) {
      audioEngine.attach(livePlayer)
    }

    audioEngine.connect(
      livePlayer,
      to: audioEngine.mainMixerNode,
      format: playbackFormat
    )

    liveAudioActive = true
    liveMuted = false

    livePlaybackStarted = false
    livePlaybackPrimedFrames = 0

    inputNode.installTap(
      onBus: 0,
      bufferSize: 1024,
      format: inputFormat
    ) { [weak self] buffer, _ in
      guard
        let self,
        self.liveAudioActive,
        !self.liveMuted,
        let data = self.convertLiveInput(
          buffer,
          to: streamFormat,
          using: converter
        )
      else {
        return
      }

      self.audioQueue.async {
        guard
          self.liveAudioActive,
          !self.liveMuted
        else {
          return
        }

        self.sendEvent(
          "onLiveAudioChunk",
          ["data": data]
        )
      }
    }

    hasLiveInputTap = true

    audioEngine.prepare()
    try audioEngine.start()

    // IMPORTANT:
    // Do NOT call livePlayer.play() here.
    //
    // Incoming Gemini audio is first queued until the small jitter
    // buffer has been primed. playLiveAudio() starts the player.

    sendEvent(
      "onLiveAudioState",
      ["state": "listening"]
    )
  }

  private func convertLiveInput(
    _ input: AVAudioPCMBuffer,
    to format: AVAudioFormat,
    using converter: AVAudioConverter
  ) -> String? {
    let ratio =
      format.sampleRate
      / input.format.sampleRate

    let capacity =
      AVAudioFrameCount(
        (
          Double(input.frameLength)
          * ratio
        ).rounded(.up)
      )
      + 1

    guard
      let output = AVAudioPCMBuffer(
        pcmFormat: format,
        frameCapacity: capacity
      )
    else {
      return nil
    }

    var suppliedInput = false
    var conversionError: NSError?

    let status = converter.convert(
      to: output,
      error: &conversionError
    ) { _, inputStatus in
      if suppliedInput {
        inputStatus.pointee = .noDataNow
        return nil
      }

      suppliedInput = true
      inputStatus.pointee = .haveData

      return input
    }

    guard
      status != .error,
      conversionError == nil,
      output.frameLength > 0,
      let channel = output.floatChannelData?[0]
    else {
      return nil
    }

    var samples = [Int16](
      repeating: 0,
      count: Int(output.frameLength)
    )

    for index in samples.indices {
      let clamped = max(
        -1,
        min(1, channel[index])
      )

      samples[index] =
        Int16(
          clamped * Float(Int16.max)
        ).littleEndian
    }

    return samples.withUnsafeBytes {
      Data($0).base64EncodedString()
    }
  }

  private func playLiveAudio(
    data encoded: String,
    sampleRate: Double
  ) throws {
    guard
      liveAudioActive,
      let data = Data(base64Encoded: encoded),
      data.count >= 2,

      let format = AVAudioFormat(
        standardFormatWithSampleRate: sampleRate,
        channels: 1
      )
    else {
      throw ForefeltSpeechError.invalidAudioFormat
    }

    let bytes = [UInt8](data)
    let frameCount = bytes.count / 2

    guard
      frameCount > 0,

      let buffer = AVAudioPCMBuffer(
        pcmFormat: format,
        frameCapacity: AVAudioFrameCount(frameCount)
      ),

      let channel = buffer.floatChannelData?[0]
    else {
      throw ForefeltSpeechError.invalidAudioFormat
    }

    buffer.frameLength =
      AVAudioFrameCount(frameCount)

    for index in 0..<frameCount {
      let offset = index * 2

      let value =
        UInt16(bytes[offset])
        | (UInt16(bytes[offset + 1]) << 8)

      channel[index] =
        Float(Int16(bitPattern: value))
        / 32_768.0
    }

    // Queue each Gemini PCM chunk behind already scheduled audio.
    livePlayer.scheduleBuffer(buffer)

    if !livePlaybackStarted {
      livePlaybackPrimedFrames += buffer.frameLength

      // Scale the ~120 ms prime threshold to the supplied rate.
      let requiredFrames = AVAudioFrameCount(
        Double(livePlaybackPrimeFrames)
        * (sampleRate / 24_000.0)
      )

      if livePlaybackPrimedFrames >= requiredFrames {
        livePlayer.play()
        livePlaybackStarted = true

        sendEvent(
          "onLiveAudioState",
          ["state": "speaking"]
        )
      }
    } else if !livePlayer.isPlaying {
      // Defensive recovery if playback stopped unexpectedly.
      livePlayer.play()
    }
  }

  private func resetLivePlayback() {
    guard liveAudioActive else {
      return
    }

    // stop() also discards currently queued Gemini audio.
    livePlayer.stop()

    livePlaybackStarted = false
    livePlaybackPrimedFrames = 0

    // Do NOT immediately call play().
    // The next Gemini audio should refill the jitter buffer first.
  }

  private func stopLiveAudio() {
    liveAudioActive = false
    liveMuted = false

    livePlaybackStarted = false
    livePlaybackPrimedFrames = 0

    if hasLiveInputTap {
      audioEngine.inputNode.removeTap(onBus: 0)
      hasLiveInputTap = false
    }

    livePlayer.stop()

    if audioEngine.isRunning {
      audioEngine.stop()
    }

    #if !targetEnvironment(simulator)
    // Only the physical-device path enables voice processing.
    try? audioEngine.inputNode.setVoiceProcessingEnabled(false)
    #endif

    liveInputConverter = nil

    try? AVAudioSession.sharedInstance().setActive(
      false,
      options: .notifyOthersOnDeactivation
    )

    sendEvent(
      "onLiveAudioState",
      ["state": "stopped"]
    )
  }

  private static func authorizationName(
    _ status: SFSpeechRecognizerAuthorizationStatus
  ) -> String {
    switch status {
    case .authorized:
      return "granted"

    case .denied:
      return "denied"

    case .restricted:
      return "restricted"

    case .notDetermined:
      return "undetermined"

    @unknown default:
      return "denied"
    }
  }
}
