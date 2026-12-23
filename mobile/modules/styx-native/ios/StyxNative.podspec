Pod::Spec.new do |s|
  s.name           = 'StyxNative'
  s.version        = '0.1.0'
  s.summary        = 'Sticker cut-out (Vision) and WhatsApp sticker-pack export for STYX'
  s.author         = 'STYX'
  s.homepage       = 'https://github.com/fawxcr8tms'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.frameworks = 'ReplayKit', 'AVFoundation'
  s.dependency 'ExpoModulesCore'
  # Already in every Expo app through expo-image; iOS can read WebP but can't write it.
  s.dependency 'SDWebImage'
  s.dependency 'SDWebImageWebPCoder'

  # DEFINES_MODULE lets Swift import the Objective-C SDWebImage pods (same as expo-image does).
  # -O: scanning a video pixel by pixel is painfully slow in an unoptimised debug build.
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_OPTIMIZATION_LEVEL' => '-O' }

  s.source_files = '**/*.swift'
end
