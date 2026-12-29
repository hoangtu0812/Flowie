Pod::Spec.new do |s|
  s.name           = 'FlowieKeys'
  s.version        = '1.0.0'
  s.summary        = 'The keys of a real keyboard, for Flowie AI'
  s.license        = 'UNLICENSED'
  s.author         = 'Flowie'
  s.homepage       = 'https://github.com/hoangtu0812/Flowie'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  install_modules_dependencies(s)

  s.source_files = '*.{h,mm,swift}'
end
