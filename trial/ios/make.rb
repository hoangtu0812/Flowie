# A project with nothing but the driver. VI: Một dự án chỉ có phần điều khiển.
require 'xcodeproj'
project = Xcodeproj::Project.new('Drive.xcodeproj')
target = project.new_target(:ui_test_bundle, 'Drive', :ios, '17.0')
target.add_file_references([project.new_file('Drive.swift')])
target.build_configurations.each do |one|
  one.build_settings.merge!('PRODUCT_BUNDLE_IDENTIFIER' => 'app.trial.drive', 'PRODUCT_NAME' => 'Drive', 'GENERATE_INFOPLIST_FILE' => 'YES', 'SWIFT_VERSION' => '5.0', 'CODE_SIGN_IDENTITY' => '-', 'CODE_SIGN_STYLE' => 'Manual', 'TARGETED_DEVICE_FAMILY' => '1,2', 'IPHONEOS_DEPLOYMENT_TARGET' => '17.0')
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.add_test_target(target)
scheme.save_as(project.path, 'Drive', true)
