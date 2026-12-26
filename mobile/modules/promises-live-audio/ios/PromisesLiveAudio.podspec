Pod::Spec.new do |s|
  s.name = 'PromisesLiveAudio'
  s.version = '1.0.0'
  s.summary = 'Local audio decoding for Promises'
  s.homepage = 'https://mypromises.xyz'
  s.license = 'Proprietary'
  s.author = 'Promises'
  s.source = { :git => 'https://github.com/akinolaking/ignite-promises.git', :tag => s.version.to_s }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = '*.swift'
  s.frameworks = 'AVFoundation'
  s.dependency 'ExpoModulesCore'
end
