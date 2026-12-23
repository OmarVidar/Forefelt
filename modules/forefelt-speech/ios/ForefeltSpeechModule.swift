import AVFoundation
import ExpoModulesCore
import Speech
import UIKit

private enum ForefeltSpeechError: Error {
  case recognizerUnavailable
  case onDeviceRecognitionUnavailable
  case invalidAudioFormat
}

internal struct LiveAudioStartOptions: Record {
  @Field
  var initialRoute: String?

  @Field
  var cellphoneEffect: Bool?

  @Field
  var proximitySensor: Bool?
}

// MARK: - Persistent real-time cellular voice-band DSP (320 Hz – 3.35 kHz)

private final class BiquadFilter {
  private var b0: Double = 1
  private var b1: Double = 0
  private var b2: Double = 0
  private var a1: Double = 0
  private var a2: Double = 0
  private var z1: Double = 0
  private var z2: Double = 0

  func reset() {
    z1 = 0
    z2 = 0
  }

  func configureHighPass(sampleRate: Double, cutoff: Double, q: Double) {
    let clampedCutoff = min(max(cutoff, 20.0), sampleRate * 0.45)
    let w0 = 2.0 * Double.pi * clampedCutoff / sampleRate
    let cosw = cos(w0)
    let sinw = sin(w0)
    let alpha = sinw / (2.0 * q)
    let a0 = 1.0 + alpha

    b0 = ((1.0 + cosw) * 0.5) / a0
    b1 = -(1.0 + cosw) / a0
    b2 = ((1.0 + cosw) * 0.5) / a0
    a1 = (-2.0 * cosw) / a0
    a2 = (1.0 - alpha) / a0
  }

  func configureLowPass(sampleRate: Double, cutoff: Double, q: Double) {
    let clampedCutoff = min(max(cutoff, 200.0), sampleRate * 0.42)
    let w0 = 2.0 * Double.pi * clampedCutoff / sampleRate
    let cosw = cos(w0)
    let sinw = sin(w0)
    let alpha = sinw / (2.0 * q)
    let a0 = 1.0 + alpha

    b0 = ((1.0 - cosw) * 0.5) / a0
    b1 = (1.0 - cosw) / a0
    b2 = ((1.0 - cosw) * 0.5) / a0
    a1 = (-2.0 * cosw) / a0
    a2 = (1.0 - alpha) / a0
  }

  func configurePeaking(sampleRate: Double, centerFreq: Double, q: Double, gainDb: Double) {
    let clampedFreq = min(max(centerFreq, 200.0), sampleRate * 0.42)
    let amp = pow(10.0, gainDb / 40.0)
    let w0 = 2.0 * Double.pi * clampedFreq / sampleRate
    let cosw = cos(w0)
    let sinw = sin(w0)
    let alpha = sinw / (2.0 * q)
    let a0 = 1.0 + alpha / amp

    b0 = (1.0 + alpha * amp) / a0
    b1 = (-2.0 * cosw) / a0
    b2 = (1.0 - alpha * amp) / a0
    a1 = (-2.0 * cosw) / a0
    a2 = (1.0 - alpha / amp) / a0
  }

  @inline(__always)
  func process(_ input: Double) -> Double {
    let out = b0 * input + z1
    z1 = b1 * input - a1 * out + z2
    z2 = b2 * input - a2 * out
    return out
  }
}

private final class CellphoneVoiceProcessor {
  private let highPass = BiquadFilter()
  private let lowPass1 = BiquadFilter()
  private let lowPass2 = BiquadFilter()
  private let presencePeak = BiquadFilter()

  private var configuredSampleRate: Double = 0
  private var envelope: Double = 0
  private var attackCoeff: Double = 0.99
  private var releaseCoeff: Double = 0.999

  func reset() {
    highPass.reset()
    lowPass1.reset()
    lowPass2.reset()
    presencePeak.reset()
    envelope = 0
  }

  private func ensureConfigured(sampleRate: Double) {
    guard abs(sampleRate - configuredSampleRate) > 1.0 else { return }
    configuredSampleRate = sampleRate
    highPass.configureHighPass(sampleRate: sampleRate, cutoff: 320.0, q: 0.7071)
    lowPass1.configureLowPass(sampleRate: sampleRate, cutoff: 3_350.0, q: 0.7071)
    lowPass2.configureLowPass(sampleRate: sampleRate, cutoff: 3_350.0, q: 0.7071)
    presencePeak.configurePeaking(sampleRate: sampleRate, centerFreq: 1_650.0, q: 1.05, gainDb: 2.8)
    attackCoeff = exp(-1.0 / (0.004 * sampleRate))
    releaseCoeff = exp(-1.0 / (0.080 * sampleRate))
    reset()
  }

  func process(samples: UnsafeMutablePointer<Float>, count: Int, sampleRate: Double) {
    ensureConfigured(sampleRate: sampleRate)

    let threshold = 0.16
    let compExponent = (1.0 / 2.5) - 1.0
    let makeupGain = 1.22
    let drive = 1.15
    let normTanh = tanh(drive)

    for index in 0..<count {
      var x = Double(samples[index])
      x = highPass.process(x)
      x = lowPass1.process(x)
      x = lowPass2.process(x)
      x = presencePeak.process(x)

      let absX = abs(x)
      if absX > envelope {
        envelope = attackCoeff * envelope + (1.0 - attackCoeff) * absX
      } else {
        envelope = releaseCoeff * envelope + (1.0 - releaseCoeff) * absX
      }

      let gain = envelope > threshold ? pow(envelope / threshold, compExponent) : 1.0
      let shaped = tanh(x * gain * makeupGain * drive) / normTanh
      samples[index] = Float(max(-0.96, min(0.96, shaped)))
    }
  }
}

public final class ForefeltSpeechModule: Module {
  private let audioEngine = AVAudioEngine()
  private let audioQueue = DispatchQueue(label: "com.forefelt.audio", qos: .userInitiated)
  private let livePlayer = AVAudioPlayerNode()
  private let cellphoneProcessor = CellphoneVoiceProcessor()

  private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
  private var recognitionTask: SFSpeechRecognitionTask?

  private var hasInputTap = false
  private var hasLiveInputTap = false

  private var liveAudioActive = false
  private var liveMuted = false
  private var liveSpeakerOn = true
  private var liveCellphoneEffect = false
  private var liveProximityEnabled = false
  private var liveInputConverter: AVAudioConverter?

  private var livePlaybackSampleRate: Double = 24_000
  private var livePlaybackStarted = false
  private var livePlaybackPrimedFrames: AVAudioFrameCount = 0
  private var playbackGeneration = 0
  private var scheduledBufferCount = 0

  private var routeObserver: NSObjectProtocol?
  private var interruptionObserver: NSObjectProtocol?
  private var engineConfigObserver: NSObjectProtocol?

  // 120 ms of Gemini audio at 24 kHz for jitter buffering before starting playback.
  private let livePlaybackPrimeFrames: AVAudioFrameCount = 2_880

  public func definition() -> ModuleDefinition {
    Name("ForefeltSpeech")

    Events(
      "onTranscription",
      "onSpeechState",
      "onSpeechError",
      "onLiveAudioChunk",
      "onLiveAudioState",
      "onLiveAudioRouteChange"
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

    AsyncFunction("startLiveAudioAsync") { (options: LiveAudioStartOptions?, promise: Promise) in
      self.audioQueue.async {
        do {
          try self.startLiveAudio(options: options)
          promise.resolve(nil)
        } catch {
          self.stopLiveAudio()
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

    AsyncFunction("setLiveSpeakerAsync") { (enabled: Bool, promise: Promise) in
      self.audioQueue.async {
        do {
          let actual = try self.setLiveSpeaker(enabled: enabled)
          promise.resolve(actual)
        } catch {
          promise.reject(
            "ERR_LIVE_ROUTE",
            "Audio speaker route could not be changed."
          )
        }
      }
    }

    AsyncFunction("setLiveCellphoneEffectAsync") { (enabled: Bool, promise: Promise) in
      self.audioQueue.async {
        self.liveCellphoneEffect = enabled
        self.cellphoneProcessor.reset()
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

    AsyncFunction("flushLivePlaybackAsync") { (promise: Promise) in
      self.audioQueue.async {
        self.flushLivePlayback()
        promise.resolve(nil)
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

  private func startLiveAudio(options: LiveAudioStartOptions?) throws {
    cancelRecognition()
    stopLiveAudio()

    let initialRoute = options?.initialRoute ?? "speaker"
    liveSpeakerOn = initialRoute == "speaker"
    liveCellphoneEffect = options?.cellphoneEffect ?? false
    liveProximityEnabled = options?.proximitySensor ?? false
    cellphoneProcessor.reset()

    try configureLiveAudioSession()
    try applyLiveOutputRoute()

    livePlaybackSampleRate = 24_000
    liveAudioActive = true
    liveMuted = false
    livePlaybackStarted = false
    livePlaybackPrimedFrames = 0
    scheduledBufferCount = 0
    playbackGeneration += 1

    try configureAndStartLiveEngine()
    installAudioObservers()
    updateProximityMonitoring()
    emitCurrentRoute()

    sendEvent(
      "onLiveAudioState",
      ["state": "listening"]
    )
  }

  private func configureLiveAudioSession() throws {
    let audioSession = AVAudioSession.sharedInstance()

    #if targetEnvironment(simulator)
    // Simulator voice-processing I/O can expose a zero-Hz input device.
    let sessionMode: AVAudioSession.Mode = .default
    #else
    let sessionMode: AVAudioSession.Mode = .voiceChat
    #endif

    // Do NOT pass .defaultToSpeaker so earpiece is the true default in voice-call mode;
    // speakerphone is controlled explicitly via overrideOutputAudioPort.
    try audioSession.setCategory(
      .playAndRecord,
      mode: sessionMode,
      options: [.allowBluetoothHFP]
    )

    try audioSession.setPreferredIOBufferDuration(0.02)

    try audioSession.setActive(
      true,
      options: .notifyOthersOnDeactivation
    )
  }

  private func applyLiveOutputRoute() throws {
    let audioSession = AVAudioSession.sharedInstance()
    try audioSession.overrideOutputAudioPort(liveSpeakerOn ? .speaker : .none)
  }

  private func configureAndStartLiveEngine() throws {
    if hasLiveInputTap {
      audioEngine.inputNode.removeTap(onBus: 0)
      hasLiveInputTap = false
    }

    if audioEngine.isRunning {
      audioEngine.stop()
    }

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
        standardFormatWithSampleRate: livePlaybackSampleRate,
        channels: 1
      )
    else {
      throw ForefeltSpeechError.invalidAudioFormat
    }

    liveInputConverter = converter

    if !audioEngine.attachedNodes.contains(livePlayer) {
      audioEngine.attach(livePlayer)
    }

    audioEngine.disconnectNodeOutput(livePlayer)
    audioEngine.connect(
      livePlayer,
      to: audioEngine.mainMixerNode,
      format: playbackFormat
    )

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
  }

  private func setLiveSpeaker(enabled: Bool) throws -> Bool {
    liveSpeakerOn = enabled
    guard liveAudioActive else {
      return liveSpeakerOn
    }

    try applyLiveOutputRoute()
    if !audioEngine.isRunning {
      try? configureAndStartLiveEngine()
    }
    updateProximityMonitoring()
    emitCurrentRoute()
    return currentRouteInfo().speakerOn
  }

  private func currentRouteInfo() -> (speakerOn: Bool, route: String) {
    let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
    for output in outputs {
      switch output.portType {
      case .builtInSpeaker:
        return (true, "speaker")
      case .bluetoothHFP, .bluetoothA2DP, .bluetoothLE:
        return (false, "bluetooth")
      case .headphones, .usbAudio, .lineOut:
        return (false, "headphones")
      case .builtInReceiver:
        return (false, "earpiece")
      default:
        continue
      }
    }
    return (liveSpeakerOn, liveSpeakerOn ? "speaker" : "earpiece")
  }

  private func emitCurrentRoute() {
    let info = currentRouteInfo()
    sendEvent(
      "onLiveAudioRouteChange",
      [
        "speakerOn": info.speakerOn,
        "route": info.route
      ]
    )
  }

  private func updateProximityMonitoring() {
    let info = currentRouteInfo()
    // Only engage screen-off proximity monitoring when actively routing to the phone earpiece.
    let shouldMonitor = liveAudioActive && liveProximityEnabled && !liveSpeakerOn && info.route == "earpiece"
    DispatchQueue.main.async {
      UIDevice.current.isProximityMonitoringEnabled = shouldMonitor
    }
  }

  private func installAudioObservers() {
    removeAudioObservers()

    let center = NotificationCenter.default

    routeObserver = center.addObserver(
      forName: AVAudioSession.routeChangeNotification,
      object: AVAudioSession.sharedInstance(),
      queue: nil
    ) { [weak self] _ in
      self?.audioQueue.async {
        guard let self, self.liveAudioActive else { return }
        let info = self.currentRouteInfo()
        self.liveSpeakerOn = info.speakerOn
        self.updateProximityMonitoring()
        self.emitCurrentRoute()
      }
    }

    engineConfigObserver = center.addObserver(
      forName: .AVAudioEngineConfigurationChange,
      object: audioEngine,
      queue: nil
    ) { [weak self] _ in
      self?.audioQueue.async {
        guard let self, self.liveAudioActive else { return }
        let hadActivePlayback = self.livePlaybackStarted || self.scheduledBufferCount > 0
        self.playbackGeneration += 1
        self.scheduledBufferCount = 0
        self.livePlaybackStarted = false
        self.livePlaybackPrimedFrames = 0
        self.cellphoneProcessor.reset()
        do {
          try self.configureAndStartLiveEngine()
        } catch {
          // Next watchdog cycle can recover if hardware is mid-transition.
        }
        if hadActivePlayback {
          self.sendEvent("onLiveAudioState", ["state": "playback_idle"])
        }
      }
    }

    interruptionObserver = center.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: AVAudioSession.sharedInstance(),
      queue: nil
    ) { [weak self] notification in
      guard
        let self,
        let rawType = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
        let type = AVAudioSession.InterruptionType(rawValue: rawType)
      else {
        return
      }

      self.audioQueue.async {
        guard self.liveAudioActive else { return }
        if type == .ended {
          do {
            try self.configureLiveAudioSession()
            try self.applyLiveOutputRoute()
            try self.configureAndStartLiveEngine()
            self.updateProximityMonitoring()
            self.emitCurrentRoute()
          } catch {
            // Leave recovery to caller if session cannot resume.
          }
        }
      }
    }
  }

  private func removeAudioObservers() {
    let center = NotificationCenter.default
    if let routeObserver {
      center.removeObserver(routeObserver)
      self.routeObserver = nil
    }
    if let interruptionObserver {
      center.removeObserver(interruptionObserver)
      self.interruptionObserver = nil
    }
    if let engineConfigObserver {
      center.removeObserver(engineConfigObserver)
      self.engineConfigObserver = nil
    }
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
      sampleRate.isFinite,
      sampleRate >= 8_000,
      sampleRate <= 96_000,
      let data = Data(base64Encoded: encoded),
      data.count >= 2,

      let format = AVAudioFormat(
        standardFormatWithSampleRate: sampleRate,
        channels: 1
      )
    else {
      throw ForefeltSpeechError.invalidAudioFormat
    }

    if abs(sampleRate - livePlaybackSampleRate) > 1.0 {
      livePlaybackSampleRate = sampleRate
      cellphoneProcessor.reset()
      resetLivePlayback()
      try configureAndStartLiveEngine()
    } else if !audioEngine.isRunning {
      try configureAndStartLiveEngine()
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

    if liveCellphoneEffect {
      cellphoneProcessor.process(
        samples: channel,
        count: frameCount,
        sampleRate: sampleRate
      )
    }

    let currentGeneration = playbackGeneration
    scheduledBufferCount += 1

    // Queue each Gemini PCM chunk behind already scheduled audio and track true drain completion.
    livePlayer.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
      self?.audioQueue.async {
        guard
          let self,
          self.liveAudioActive,
          self.playbackGeneration == currentGeneration
        else {
          return
        }

        self.scheduledBufferCount = max(0, self.scheduledBufferCount - 1)

        if self.scheduledBufferCount == 0 && self.livePlaybackStarted {
          self.livePlaybackStarted = false
          self.livePlaybackPrimedFrames = 0
          self.sendEvent("onLiveAudioState", ["state": "playback_idle"])
        }
      }
    }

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

  private func flushLivePlayback() {
    guard liveAudioActive else { return }

    if !livePlaybackStarted && scheduledBufferCount > 0 {
      if !audioEngine.isRunning {
        try? configureAndStartLiveEngine()
      }
      livePlayer.play()
      livePlaybackStarted = true
      sendEvent("onLiveAudioState", ["state": "speaking"])
    } else if scheduledBufferCount == 0 {
      livePlaybackStarted = false
      livePlaybackPrimedFrames = 0
      sendEvent("onLiveAudioState", ["state": "playback_idle"])
    }
  }

  private func resetLivePlayback() {
    guard liveAudioActive else {
      return
    }

    playbackGeneration += 1
    scheduledBufferCount = 0
    livePlaybackStarted = false
    livePlaybackPrimedFrames = 0
    cellphoneProcessor.reset()

    // stop() also discards currently queued Gemini audio.
    livePlayer.stop()
  }

  private func stopLiveAudio() {
    let wasActive = liveAudioActive
    liveAudioActive = false
    liveMuted = false
    liveProximityEnabled = false
    liveCellphoneEffect = false

    playbackGeneration += 1
    scheduledBufferCount = 0
    livePlaybackStarted = false
    livePlaybackPrimedFrames = 0
    cellphoneProcessor.reset()

    removeAudioObservers()

    DispatchQueue.main.async {
      UIDevice.current.isProximityMonitoringEnabled = false
    }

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

    try? AVAudioSession.sharedInstance().overrideOutputAudioPort(.none)
    try? AVAudioSession.sharedInstance().setActive(
      false,
      options: .notifyOthersOnDeactivation
    )

    if wasActive {
      sendEvent(
        "onLiveAudioState",
        ["state": "stopped"]
      )
    }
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
