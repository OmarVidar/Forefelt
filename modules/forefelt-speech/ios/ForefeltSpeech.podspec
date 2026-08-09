Pod::Spec.new do |s|
  s.name           = 'ForefeltSpeech'
  s.version        = '1.0.0'
  s.summary        = 'Private on-device speech transcription for Forefelt'
  s.description    = 'A small Expo module that transcribes temporary microphone input using Apple Speech.'
  s.author         = 'Omar Vidar'
  s.homepage       = 'https://forefelt.app'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }

  s.source_files = '**/*.{h,m,mm,swift,hpp,cpp}'
end
