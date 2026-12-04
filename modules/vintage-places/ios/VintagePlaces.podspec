Pod::Spec.new do |s|
  s.name           = 'VintagePlaces'
  s.version        = '1.0.0'
  s.summary        = 'Searches Apple Maps for the place a post names, by words or near a point.'
  s.description    = 'Local Expo module. MKLocalSearch over the query a member types, and MKLocalPointsOfInterestRequest with the town around a point the composer gives, returning named places with enough address to tell them apart. Also reads the PHAsset location of the one photograph being posted.'
  s.author         = 'VINTAGE'
  s.homepage       = 'https://github.com/chaikatz/Vintage-Social'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'MapKit', 'Photos'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,swift}"
end
