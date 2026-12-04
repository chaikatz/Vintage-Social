import ExpoModulesCore
import Foundation
import MapKit
import Photos

/// Finds the place a post names.
///
/// Apple Maps already draws the map a profile is read on, so its search is
/// the natural source for the places a member picks from: restaurants,
/// hotels, landmarks, neighbourhoods, towns. Each result carries enough of
/// its address to tell it from another of the same name, and a point that
/// is the place's own. No key, no account, no quota beyond the system's own.
///
/// `search` works from the words a member types, worldwide. Two searches
/// run for every query. The completer is what Maps itself types ahead
/// with: it matches the first letters of a name, so "bar pi" already
/// offers Bar Pitti. The full search ranks by relevance to whole words.
/// Their answers are merged, completions first, with the same place never
/// listed twice — so a member sees what they mean as they type it, not
/// only once they have spelled it exactly.
///
/// `nearby` names the places around a point the composer hands it: where
/// the photograph being posted records it was taken, or where the phone is
/// after the member has tapped "Use my current location". It answers with
/// points of interest and the town, each with its own point — never the
/// point it started from, and never a street address. Nothing in this
/// module asks where the phone is; the composer's one reading, on that
/// tap, comes from expo-location.
///
/// `photoPoint` reads where one photograph in the library was taken, for
/// the one being posted, and nothing else about it.
public class VintagePlacesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VintagePlaces")

    AsyncFunction("search") { (query: String, promise: Promise) in
      let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
      if trimmed.count < 2 {
        promise.resolve([[String: Any]]())
        return
      }
      DispatchQueue.main.async {
        PlaceFinder(query: trimmed).run { results in promise.resolve(results) }
      }
    }

    AsyncFunction("nearby") { (lat: Double, lng: Double, radius: Double, promise: Promise) in
      let center = CLLocationCoordinate2D(latitude: lat, longitude: lng)
      if !CLLocationCoordinate2DIsValid(center) || (lat == 0 && lng == 0) {
        promise.resolve([[String: Any]]())
        return
      }
      // Never wider than a kilometre, nor than Maps allows; 0 asks for the town alone.
      let within = radius.isFinite ? max(0, min(radius, NearbyFinder.farthest, MKLocalPointsOfInterestRequest.maxRadius)) : 0
      DispatchQueue.main.async {
        NearbyFinder(center: center, radius: within).run { results in
          if let results = results {
            promise.resolve(results)
          } else {
            promise.reject("unreachable", "Apple Maps could not be reached.")
          }
        }
      }
    }

    AsyncFunction("photoPoint") { (id: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        // The same rule as the Memory Room's reads: full or limited access,
        // never a prompt. A photograph opened from the roll or the room is
        // always one the library lets VINTAGE see.
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        guard status == .authorized || status == .limited, !id.isEmpty else {
          promise.resolve(nil)
          return
        }
        // Only the point the library keeps for the photograph: no image, no
        // file, no network, no other metadata.
        let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject
        guard let coordinate = asset?.location?.coordinate,
              CLLocationCoordinate2DIsValid(coordinate),
              !(coordinate.latitude == 0 && coordinate.longitude == 0) else {
          promise.resolve(nil)
          return
        }
        promise.resolve(["lat": coordinate.latitude, "lng": coordinate.longitude])
      }
    }
  }

  /// One result, in the shape the picker draws.
  static func describe(_ item: MKMapItem) -> [String: Any]? {
    let placemark = item.placemark
    let coordinate = placemark.coordinate
    guard CLLocationCoordinate2DIsValid(coordinate) else { return nil }
    let name = item.name ?? placemark.name ?? ""
    if name.isEmpty { return nil }

    // A short address: the locality and country are what tell two places
    // of the same name apart; the street when it is the whole story.
    var parts: [String] = []
    if let street = placemark.thoroughfare, !street.isEmpty, item.pointOfInterestCategory != nil {
      parts.append(street)
    }
    if let locality = placemark.locality, !locality.isEmpty, locality != name {
      parts.append(locality)
    } else if let area = placemark.subAdministrativeArea, !area.isEmpty, area != name {
      parts.append(area)
    }
    if let region = placemark.administrativeArea, !region.isEmpty, region != name, !parts.contains(region) {
      parts.append(region)
    }
    if let country = placemark.country, !country.isEmpty, country != name {
      parts.append(country)
    }
    let subtitle = parts.joined(separator: ", ")

    // Apple hands out a stable identifier from iOS 18; earlier systems get
    // a key derived from the point and the name, which is stable enough
    // for "the same place on another post".
    var identifier = String(format: "apple:%.5f,%.5f:%@", coordinate.latitude, coordinate.longitude, name)
    if #available(iOS 18.0, *) {
      if let id = item.identifier?.rawValue, !id.isEmpty {
        identifier = "apple:" + id
      }
    }

    return [
      "id": String(identifier.prefix(200)),
      "name": name,
      "subtitle": subtitle,
      "lat": coordinate.latitude,
      "lng": coordinate.longitude,
      "category": item.pointOfInterestCategory?.rawValue ?? ""
    ]
  }
}

/// One query's two searches, merged. Lives on the main thread (the
/// completer's delegate requires it) and keeps itself alive until done.
private final class PlaceFinder: NSObject, MKLocalSearchCompleterDelegate {
  private let query: String
  private let completer = MKLocalSearchCompleter()
  private var completions: [MKMapItem] = []
  private var fullSearch: [MKMapItem] = []
  private var completionsDone = false
  private var fullSearchDone = false
  private var finished = false
  private var done: (([[String: Any]]) -> Void)?
  private var keepAlive: PlaceFinder?

  /// How many type-ahead completions are resolved to real places.
  private static let completionsResolved = 6

  init(query: String) {
    self.query = query
    super.init()
    keepAlive = self
  }

  func run(_ done: @escaping ([[String: Any]]) -> Void) {
    self.done = done

    // The whole world, so "Bar Pitti" is found from anywhere. Apple ranks
    // by relevance to the words, not by distance, when no region is given
    // — which is what a place written on a photograph wants.
    let request = MKLocalSearch.Request()
    request.naturalLanguageQuery = query
    request.resultTypes = [.pointOfInterest, .address]
    MKLocalSearch(request: request).start { [weak self] response, _ in
      // "No results" arrives as an error on some systems; an empty list is
      // the honest answer to that, not a failure.
      self?.fullSearch = response?.mapItems ?? []
      self?.fullSearchDone = true
      self?.finishIfReady()
    }

    completer.delegate = self
    completer.resultTypes = [.pointOfInterest, .address, .query]
    completer.queryFragment = query

    // Neither search may hold the picker for long; whatever has arrived by
    // then is the answer.
    DispatchQueue.main.asyncAfter(deadline: .now() + 3.0) { [weak self] in
      self?.completionsDone = true
      self?.fullSearchDone = true
      self?.finishIfReady()
    }
  }

  func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
    resolve(Array(completer.results.prefix(PlaceFinder.completionsResolved)))
  }

  func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {
    completionsDone = true
    finishIfReady()
  }

  /// Each completion is a suggestion, not yet a place: ask Maps for the
  /// place behind it, keeping the order the completer gave.
  private func resolve(_ results: [MKLocalSearchCompletion]) {
    if results.isEmpty {
      completionsDone = true
      finishIfReady()
      return
    }
    var slots = [MKMapItem?](repeating: nil, count: results.count)
    let group = DispatchGroup()
    for (i, completion) in results.enumerated() {
      group.enter()
      MKLocalSearch(request: MKLocalSearch.Request(completion: completion)).start { response, _ in
        slots[i] = response?.mapItems.first
        group.leave()
      }
    }
    group.notify(queue: .main) { [weak self] in
      self?.completions = slots.compactMap { $0 }
      self?.completionsDone = true
      self?.finishIfReady()
    }
  }

  private func finishIfReady() {
    guard !finished, completionsDone, fullSearchDone else { return }
    finished = true
    var seen = Set<String>()
    var out: [[String: Any]] = []
    for item in completions + fullSearch {
      guard let described = VintagePlacesModule.describe(item), let id = described["id"] as? String else { continue }
      // The same place from both searches, or two entries for one spot.
      let key = id + "|" + ((described["name"] as? String) ?? "").lowercased()
      if seen.contains(key) { continue }
      seen.insert(key)
      out.append(described)
      if out.count >= 20 { break }
    }
    done?(out)
    done = nil
    keepAlive = nil
  }
}

/// The places around one point: the points of interest within the radius,
/// nearest first, then the town the point is in. Lives on the main thread,
/// where Maps and the geocoder answer, and keeps itself alive until done.
/// Like PlaceFinder it never holds the sheet for long: whatever has arrived
/// after three seconds is the answer. When nothing arrived and a part that
/// was asked failed or ran out of time, the answer is nil, so the sheet can
/// tell "Maps could not be reached" from "nothing named here".
private final class NearbyFinder {
  /// The farthest it looks, in metres.
  static let farthest: CLLocationDistance = 1000
  /// How many points of interest are offered before the town.
  private static let named = 12

  private enum Part {
    case skipped
    case waiting
    case answered
    case failed
  }

  private let center: CLLocationCoordinate2D
  private let radius: CLLocationDistance
  /// Held for as long as the finder lives: a geocoder let go of mid-lookup
  /// can drop its answer.
  private let geocoder = CLGeocoder()
  private var placesSearch: MKLocalSearch?
  private var townSearch: MKLocalSearch?
  private var places: [MKMapItem] = []
  private var town: MKMapItem?
  private var placesPart: Part
  private var townPart: Part = .waiting
  private var finished = false
  private var done: (([[String: Any]]?) -> Void)?
  private var keepAlive: NearbyFinder?

  init(center: CLLocationCoordinate2D, radius: CLLocationDistance) {
    self.center = center
    self.radius = radius
    self.placesPart = radius > 0 ? .waiting : .skipped
    keepAlive = self
  }

  func run(_ done: @escaping ([[String: Any]]?) -> Void) {
    self.done = done
    if placesPart == .waiting {
      findPlaces()
    }
    findTown()
    DispatchQueue.main.asyncAfter(deadline: .now() + 3.0) { [weak self] in
      self?.finish()
    }
  }

  /// Restaurants, cafés, beaches, landmarks, hotels: the named places a
  /// photograph is taken at, without the cash machines, chargers, car
  /// parks and toilets.
  private func findPlaces() {
    let request = MKLocalPointsOfInterestRequest(center: center, radius: radius)
    request.pointOfInterestFilter = MKPointOfInterestFilter(excluding: [.atm, .evCharger, .parking, .restroom])
    // Swift names Objective-C's initWithPointsOfInterestRequest: as
    // init(request:); Xcode refuses the longer label.
    let search = MKLocalSearch(request: request)
    placesSearch = search
    search.start { [weak self] response, error in
      guard let self = self, !self.finished else { return }
      if let response = response {
        self.places = response.mapItems
        self.placesPart = .answered
      } else {
        self.placesPart = NearbyFinder.foundNothing(error) ? .answered : .failed
      }
      self.finishIfReady()
    }
  }

  /// The town, with the town's own point: the geocoder names the locality
  /// the point is in, and Maps finds that locality as a place. Only an
  /// answer with no street is kept, so it is never anyone's address.
  private func findTown() {
    let location = CLLocation(latitude: center.latitude, longitude: center.longitude)
    geocoder.reverseGeocodeLocation(location) { [weak self] placemarks, error in
      guard let self = self, !self.finished else { return }
      guard let mark = placemarks?.first else {
        self.townPart = NearbyFinder.foundNothing(error) ? .answered : .failed
        self.finishIfReady()
        return
      }
      let named = [mark.locality, mark.subAdministrativeArea].compactMap { $0 }.filter { !$0.isEmpty }
      guard let locality = named.first else {
        self.townPart = .answered
        self.finishIfReady()
        return
      }
      var words = [locality]
      for part in [mark.administrativeArea, mark.country] {
        if let part = part, !part.isEmpty, !words.contains(part) {
          words.append(part)
        }
      }
      let request = MKLocalSearch.Request()
      request.naturalLanguageQuery = words.joined(separator: ", ")
      request.resultTypes = .address
      request.region = MKCoordinateRegion(center: self.center, latitudinalMeters: 40_000, longitudinalMeters: 40_000)
      let search = MKLocalSearch(request: request)
      self.townSearch = search
      search.start { [weak self] response, error in
        guard let self = self, !self.finished else { return }
        if let response = response {
          self.town = response.mapItems.first(where: { item in
            item.placemark.thoroughfare == nil && item.placemark.subThoroughfare == nil
          })
          self.townPart = .answered
        } else {
          self.townPart = NearbyFinder.foundNothing(error) ? .answered : .failed
        }
        self.finishIfReady()
      }
    }
  }

  /// "Nothing here" arrives as an error on some systems; that is an answer, not a failure.
  private static func foundNothing(_ error: Error?) -> Bool {
    guard let error = error else { return true }
    if let mapError = error as? MKError, mapError.code == .placemarkNotFound {
      return true
    }
    if let geocodeError = error as? CLError, geocodeError.code == .geocodeFoundNoResult {
      return true
    }
    return false
  }

  private func finishIfReady() {
    if placesPart == .waiting || townPart == .waiting {
      return
    }
    finish()
  }

  private func finish() {
    guard !finished else { return }
    finished = true
    placesSearch?.cancel()
    townSearch?.cancel()
    geocoder.cancelGeocode()

    let from = CLLocation(latitude: center.latitude, longitude: center.longitude)
    let nearest = places
      .map { item -> (MKMapItem, CLLocationDistance) in
        let point = item.placemark.coordinate
        return (item, from.distance(from: CLLocation(latitude: point.latitude, longitude: point.longitude)))
      }
      .sorted { $0.1 < $1.1 }
      .map { $0.0 }

    var seen = Set<String>()
    var out: [[String: Any]] = []
    var named = 0
    for item in nearest + [town].compactMap({ $0 }) {
      let isTown = item === town
      if !isTown && named >= NearbyFinder.named {
        continue
      }
      guard let described = VintagePlacesModule.describe(item), let id = described["id"] as? String else { continue }
      // The same place twice, or the town also listed as a place.
      let key = id + "|" + ((described["name"] as? String) ?? "").lowercased()
      if seen.contains(key) {
        continue
      }
      seen.insert(key)
      out.append(described)
      if !isTown {
        named += 1
      }
    }

    // Nothing at all, and some part asked had no real answer (it failed, or
    // ran out of time): that is "not now", not "nothing here", so the sheet
    // says so and asks again next time. A part skipped (radius 0) counts as
    // answered; only every part answering with nothing is "nothing here".
    let unsure = [placesPart, townPart].contains { $0 == .failed || $0 == .waiting }
    done?(out.isEmpty && unsure ? nil : out)
    done = nil
    keepAlive = nil
  }
}
