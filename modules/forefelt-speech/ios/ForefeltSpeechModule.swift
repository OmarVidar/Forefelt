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
  private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
  private var recognitionTask: SFSpeechRecognitionTask?
  private var hasInputTap = false

  public func definition() -> ModuleDefinition {
    Name("ForefeltSpeech")

    Events("onTranscription", "onSpeechState", "onSpeechError")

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

    AsyncFunction("startAsync") { (localeIdentifier: String?, promise: Promise) in
      DispatchQueue.main.async {
        do {
          try self.start(localeIdentifier: localeIdentifier)
          promise.resolve(nil)
        } catch ForefeltSpeechError.onDeviceRecognitionUnavailable {
          promise.reject("ERR_ON_DEVICE_UNAVAILABLE", "On-device speech recognition is unavailable for this language.")
        } catch ForefeltSpeechError.recognizerUnavailable {
          promise.reject("ERR_RECOGNIZER_UNAVAILABLE", "Speech recognition is temporarily unavailable.")
        } catch ForefeltSpeechError.invalidAudioFormat {
          promise.reject("ERR_AUDIO_FORMAT", "The microphone did not provide a usable audio format.")
        } catch {
          promise.reject(error)
        }
      }
    }

    AsyncFunction("stopAsync") { (promise: Promise) in
      DispatchQueue.main.async {
        self.finishAudioInput()
        self.recognitionRequest?.endAudio()
        self.sendEvent("onSpeechState", ["state": "processing"])
        promise.resolve(nil)
      }
    }

    AsyncFunction("cancelAsync") { (promise: Promise) in
      DispatchQueue.main.async {
        self.cancelRecognition()
        self.sendEvent("onSpeechState", ["state": "idle"])
        promise.resolve(nil)
      }
    }

    OnDestroy {
      self.cancelRecognition()
    }
  }

  private func start(localeIdentifier: String?) throws {
    cancelRecognition()

    let locale = localeIdentifier.map(Locale.init(identifier:)) ?? Locale.current
    guard let recognizer = SFSpeechRecognizer(locale: locale), recognizer.isAvailable else {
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
    try audioSession.setCategory(.record, mode: .measurement, options: [.duckOthers, .allowBluetoothHFP])
    try audioSession.setActive(true, options: .notifyOthersOnDeactivation)

    let inputNode = audioEngine.inputNode
    let format = inputNode.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw ForefeltSpeechError.invalidAudioFormat
    }

    inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak request] buffer, _ in
      request?.append(buffer)
    }
    hasInputTap = true

    audioEngine.prepare()
    try audioEngine.start()
    sendEvent("onSpeechState", ["state": "listening"])

    recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
      guard let self else { return }

      if let result {
        self.sendEvent("onTranscription", [
          "transcript": result.bestTranscription.formattedString,
          "isFinal": result.isFinal
        ])
        if result.isFinal {
          self.finishRecognition()
          self.sendEvent("onSpeechState", ["state": "idle"])
        }
      }

      if let error {
        self.sendEvent("onSpeechError", ["message": error.localizedDescription])
        self.finishRecognition()
        self.sendEvent("onSpeechState", ["state": "idle"])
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
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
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

  private static func authorizationName(_ status: SFSpeechRecognizerAuthorizationStatus) -> String {
    switch status {
    case .authorized: return "granted"
    case .denied: return "denied"
    case .restricted: return "restricted"
    case .notDetermined: return "undetermined"
    @unknown default: return "denied"
    }
  }
}
