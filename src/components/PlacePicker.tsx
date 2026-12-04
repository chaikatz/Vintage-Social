import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { colors, spacing, type } from "@/theme";
import {
  PHOTO_RADIUS_M,
  canSearchNearby,
  canSearchPlaces,
  nearRadiusFor,
  nearbyPlaces,
  searchPlaces,
  type Place,
} from "@/api/places";
import type { Point } from "@/utils/geocode";
import { askWhereYouAre } from "@/utils/currentPosition";
import { markWhereNoticeSeen, whereNoticeSeen } from "@/utils/whereNotice";
import { MAX_LOCATION_LENGTH } from "@/utils/validation";
import { KEYBOARD_DONE } from "@/components/KeyboardDone";

/** What the composer holds: a chosen place, or words with no point behind them. */
export type PlaceChoice = { kind: "place"; place: Place } | { kind: "text"; text: string } | null;

interface Props {
  visible: boolean;
  value: PlaceChoice;
  /** Where the photograph records it was taken, on a phone that can suggest the places near it. */
  photoPoint?: Point | null;
  onChange: (next: PlaceChoice) => void;
  onClose: () => void;
}

/** The places near where the photograph was taken: asked for once a point, again after a failure. */
interface FromPhoto {
  state: "idle" | "finding" | "found" | "failed";
  places: Place[];
}

/** The places near the phone, after a tap on "Use my current location". */
interface NearYou {
  state: "idle" | "finding" | "found" | "off" | "servicesOff" | "unavailable" | "failed";
  places: Place[];
  /** iOS gave only an approximate location (Precise Location off): the town alone is offered. */
  approximate: boolean;
}

/**
 * The note under "Use my current location" once it has answered, or null
 * when the places alone say it. "Location is off" is drawn with its link
 * to Settings; these are its words as VoiceOver reads them.
 */
function nearYouNote(near: NearYou): string | null {
  switch (near.state) {
    case "found":
      if (near.places.length === 0) return "Nothing named near here. You can still write the name.";
      // Only with the town there to show: approximate and nothing found is "nothing named".
      return near.approximate ? "Your location is approximate, so only the town is offered." : null;
    case "off":
      return "Location is off for VINTAGE. You can type the place, or allow it in Settings.";
    case "servicesOff":
      return "Location Services are off on this iPhone. You can type the place.";
    case "unavailable":
      return "Couldn’t find where you are just now. You can type the place.";
    case "failed":
      return "Places couldn’t be found just now. You can still write the name.";
    default:
      return null;
  }
}

/** What VoiceOver says once "Use my current location" has answered: the note, or how many places are listed. */
function nearYouSpoken(near: NearYou): string | null {
  const note = nearYouNote(near);
  if (near.state !== "found" || near.places.length === 0) return note;
  const count = near.places.length === 1 ? "One place" : `${near.places.length} places`;
  return [`${count} near you, listed below.`, note].filter(Boolean).join(" ");
}

/**
 * What the field holds once the choice changes: the words of a place kept
 * as words, and nothing for a place chosen from the map — so Return can
 * never turn a chosen place into words with no point.
 */
function startingQuery(value: PlaceChoice): string {
  return value?.kind === "text" ? value.text : "";
}

/**
 * Where the photograph was taken.
 *
 * A sheet over the darkroom. Type a few letters and Apple Maps answers
 * with real places — a restaurant, a hotel, a beach, a town — each with
 * enough of its address to tell it from another of the same name. Choose
 * one and the post is pinned to that place's own point on the map. The
 * words you typed are always offered as a plain caption-line too, for a
 * place that is not on any map.
 *
 * On an iPhone whose Maps module can, the sheet also suggests before
 * anything is typed. When the photograph records where it was taken, the
 * named places near that point come first, then its town. Under them,
 * "Use my current location" finds the places near the phone — and only
 * that tap ever asks iOS where the phone is (`askWhereYouAre`), once, for
 * while the app is in use. The phone's point lives in that tap's own
 * variables and goes no further than the search. Nothing is attached
 * until a place is chosen, and the post keeps only that place, with its
 * own point. Typing works as it always has, and the suggestions step
 * aside while it does.
 */
export function PlacePicker({ visible, value, photoPoint = null, onChange, onClose }: Props) {
  const router = useRouter();
  const [q, setQ] = useState(() => startingQuery(value));
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const searchable = canSearchPlaces();
  const nearbyOn = canSearchNearby();
  const [fromPhoto, setFromPhoto] = useState<FromPhoto>({ state: "idle", places: [] });
  const [nearYou, setNearYou] = useState<NearYou>({ state: "idle", places: [], approximate: false });
  // Said once on this phone, the first time the sheet can suggest places.
  const [notice, setNotice] = useState(false);
  // The same, for the photograph's lookup in the very effect cycle that puts the note up.
  const noticeUp = useRef(false);
  const showNotice = (up: boolean) => {
    noticeUp.current = up;
    setNotice(up);
  };
  const policyAfterClose = useRef(false);

  // The field follows the choice when the choice changes: a place chosen,
  // words kept, the place removed, or the Where row's X. Words typed and
  // left with Done, nothing chosen, are still there on the next opening.
  useEffect(() => {
    if (!visible) setQ(startingQuery(value));
    // Only when the choice changes: closing the sheet leaves the field as it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // Each opening: the note that Where can now suggest places, the first time only.
  useEffect(() => {
    if (!visible) {
      showNotice(false);
      return;
    }
    policyAfterClose.current = false;
    if (nearbyOn && !whereNoticeSeen()) {
      showNotice(true);
      markWhereNoticeSeen();
    }
    // showNotice only sets state and a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, nearbyOn]);

  // Debounced: the map is asked once the typing pauses, never per key.
  useEffect(() => {
    if (!visible) return;
    const query = q.trim();
    if (query.length < 2 || !searchable) {
      setResults([]);
      setSearching(false);
      setFailed(false);
      return;
    }
    let live = true;
    setSearching(true);
    setFailed(false);
    const t = setTimeout(() => {
      searchPlaces(query)
        .then((found) => {
          if (!live) return;
          setResults(found);
          setSearching(false);
        })
        .catch(() => {
          if (!live) return;
          setResults([]);
          setFailed(true);
          setSearching(false);
        });
    }, 180);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, visible, searchable]);

  // The places near where the photograph was taken: asked when the sheet
  // opens, once for each point. The answer is kept even if the sheet has
  // closed meanwhile; an answer for an earlier point is dropped. A lookup
  // that failed is asked again the next time the sheet opens. While the
  // note is up, the first time, nothing is asked: the point goes to Apple
  // Maps only after the note that says so is put away (OK, or closing).
  const photoAsked = useRef<string | null>(null);
  useEffect(() => {
    if (!visible || !nearbyOn || !photoPoint || noticeUp.current) return;
    const key = `${photoPoint.lat},${photoPoint.lng}`;
    if (photoAsked.current === key) return;
    photoAsked.current = key;
    setFromPhoto({ state: "finding", places: [] });
    nearbyPlaces(photoPoint, PHOTO_RADIUS_M).then(
      (places) => {
        if (photoAsked.current !== key) return;
        setFromPhoto({ state: "found", places });
      },
      () => {
        if (photoAsked.current !== key) return;
        photoAsked.current = null;
        setFromPhoto({ state: "failed", places: [] });
      },
    );
    // `notice`: asked again once the note is put away.
  }, [visible, nearbyOn, photoPoint, notice]);

  // "Use my current location": only ever from the tap, one at a time.
  const findingNear = useRef(false);
  // The answer is shown, and said aloud for VoiceOver, which would otherwise hear nothing change.
  const settleNear = (next: NearYou) => {
    setNearYou(next);
    const said = nearYouSpoken(next);
    if (said) AccessibilityInfo.announceForAccessibility(said);
  };
  const findNearMe = async () => {
    if (findingNear.current) return;
    findingNear.current = true;
    setNearYou({ state: "finding", places: [], approximate: false });
    try {
      const where = await askWhereYouAre();
      if (where.kind !== "here") {
        settleNear({ state: where.kind, places: [], approximate: false });
        return;
      }
      // The phone's point stays here, in this tap: only the places found near it are kept.
      const radius = nearRadiusFor(where.accuracy);
      try {
        const places = await nearbyPlaces(where.point, radius);
        settleNear({ state: "found", places, approximate: radius === 0 });
      } catch {
        settleNear({ state: "failed", places: [], approximate: radius === 0 });
      }
    } finally {
      findingNear.current = false;
    }
  };

  const choose = (place: Place) => {
    onChange({ kind: "place", place });
    onClose();
  };
  const useTyped = () => {
    const text = q.trim().slice(0, MAX_LOCATION_LENGTH);
    // A place from the map reopens on an empty field, so an empty Return
    // there only closes the sheet: "Remove the place" is how it goes.
    if (!text && value?.kind === "place") {
      onClose();
      return;
    }
    onChange(text ? { kind: "text", text } : null);
    onClose();
  };
  const clear = () => {
    setQ("");
    onChange(null);
    onClose();
  };
  // The policy is a page of its own: the sheet goes first, then the page opens.
  const openPolicy = () => {
    policyAfterClose.current = true;
    onClose();
  };
  const onDismiss = () => {
    if (!policyAfterClose.current) return;
    policyAfterClose.current = false;
    router.push("/legal/privacy");
  };

  const typed = q.trim();
  const nearNote = nearYouNote(nearYou);
  const findingYou = nearYou.state === "finding";
  // Suggestions while nothing much is typed; typing sets them aside, and clearing the field brings them back.
  const suggesting = nearbyOn && typed.length < 2;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onDismiss={onDismiss}>
      <View style={styles.root}>
        <View style={styles.head}>
          <Text style={styles.title}>Where was this</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Done">
            <Text style={styles.done}>Done</Text>
          </Pressable>
        </View>

        <View style={styles.searchWrap}>
          <Feather name="map-pin" size={15} color={colors.inkFaint} />
          <TextInput
            inputAccessoryViewID={KEYBOARD_DONE}
            value={q}
            onChangeText={(t) => setQ(t.slice(0, MAX_LOCATION_LENGTH))}
            placeholder={searchable ? "A restaurant, a hotel, a town…" : "A town, a street, a bar"}
            placeholderTextColor={colors.inkFaint}
            autoCapitalize="words"
            autoCorrect={false}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={useTyped}
            style={styles.input}
          />
          {q ? (
            <Pressable hitSlop={10} onPress={() => setQ("")} accessibilityLabel="Clear">
              <Feather name="x" size={15} color={colors.inkFaint} />
            </Pressable>
          ) : null}
        </View>

        <FlatList
          data={results}
          keyExtractor={(p) => p.id}
          keyboardShouldPersistTaps="handled"
          // A drag puts the keyboard away, so more of the suggestions show.
          keyboardDismissMode="on-drag"
          ListHeaderComponent={
            <>
              {notice ? (
                <View style={styles.notice}>
                  <Text style={[styles.heading, styles.noticeLabel]}>New in Where</Text>
                  <Text style={styles.noticeBody}>
                    Where can now suggest places: near where your photograph was taken, when it records that, and near
                    you, when you tap “Use my current location”. To find them, your phone sends that point to Apple
                    Maps. Nothing is added to the post until you choose a place, and only that place is kept.
                  </Text>
                  <View style={styles.noticeFoot}>
                    <Text style={styles.link} onPress={openPolicy} accessibilityRole="link">
                      The Privacy Policy says more
                    </Text>
                    <Pressable onPress={() => showNotice(false)} hitSlop={10} accessibilityRole="button">
                      <Text style={styles.done}>OK</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
              {typed.length > 0 ? (
                <Pressable style={styles.row} onPress={useTyped}>
                  <View style={styles.mark}>
                    <Feather name="type" size={14} color={colors.inkSoft} />
                  </View>
                  <View style={styles.rowText}>
                    <Text style={styles.name} numberOfLines={1}>
                      “{typed}”
                    </Text>
                    <Text style={styles.subtitle}>Just the words — no point on the map</Text>
                  </View>
                </Pressable>
              ) : null}
              {searching ? <ActivityIndicator style={styles.spinner} color={colors.inkFaint} /> : null}
              {failed ? <Text style={styles.note}>Places couldn’t be searched just now. You can still write the name.</Text> : null}
              {!searchable && typed.length > 0 ? (
                <Text style={styles.note}>Place search is on the phone. Here the name is kept as written.</Text>
              ) : null}
              {searchable && !searching && !failed && typed.length >= 2 && results.length === 0 ? (
                <Text style={styles.note}>Nothing by that name on the map.</Text>
              ) : null}
              {suggesting && photoPoint && !notice ? (
                <>
                  <Text style={styles.heading}>Where this was taken</Text>
                  {fromPhoto.state === "idle" || fromPhoto.state === "finding" ? (
                    <ActivityIndicator style={styles.spinner} color={colors.inkFaint} />
                  ) : null}
                  {fromPhoto.places.map((p) => (
                    <PlaceRow key={`photo:${p.id}`} place={p} onChoose={choose} />
                  ))}
                  {fromPhoto.state === "found" && fromPhoto.places.length === 0 ? (
                    <Text style={styles.note}>Nothing named near where this was taken. You can still write the name.</Text>
                  ) : null}
                  {fromPhoto.state === "failed" ? (
                    <Text style={styles.note}>Places couldn’t be found just now. You can still write the name.</Text>
                  ) : null}
                </>
              ) : null}
              {suggesting ? (
                <>
                  <Pressable
                    style={[styles.row, photoPoint && !notice ? styles.rowAfter : null]}
                    onPress={findNearMe}
                    accessibilityRole="button"
                    accessibilityLabel={findingYou ? "Use my current location. Finding where you are…" : "Use my current location"}
                    accessibilityState={{ busy: findingYou }}
                    accessibilityHint="Suggests places near you now. Asks for your location only when you tap."
                  >
                    <View style={styles.mark}>
                      <Feather name="navigation" size={14} color={colors.inkSoft} />
                    </View>
                    <View style={styles.rowText}>
                      <Text style={styles.name} numberOfLines={1}>
                        Use my current location
                      </Text>
                      <Text style={styles.subtitle} numberOfLines={1}>
                        {findingYou ? "Finding where you are…" : "Places near you now. Only when you tap."}
                      </Text>
                    </View>
                  </Pressable>
                  {nearYou.state === "found" && nearYou.places.length > 0 ? (
                    <>
                      <Text style={styles.heading}>Near you</Text>
                      {nearYou.places.map((p) => (
                        <PlaceRow key={`near:${p.id}`} place={p} onChoose={choose} />
                      ))}
                    </>
                  ) : null}
                  {nearYou.state === "off" ? (
                    <Text style={styles.note}>
                      Location is off for VINTAGE. You can type the place, or allow it in{" "}
                      <Text style={styles.link} onPress={() => void Linking.openSettings()} accessibilityRole="link">
                        Settings
                      </Text>
                      .
                    </Text>
                  ) : nearNote ? (
                    <Text style={styles.note}>{nearNote}</Text>
                  ) : null}
                </>
              ) : null}
            </>
          }
          renderItem={({ item }) => <PlaceRow place={item} onChoose={choose} />}
          ListFooterComponent={
            value ? (
              <Pressable style={styles.remove} onPress={clear} hitSlop={8}>
                <Text style={styles.removeText}>Remove the place</Text>
              </Pressable>
            ) : null
          }
        />
      </View>
    </Modal>
  );
}

/** One place on the map, as every list in the sheet draws it. */
function PlaceRow({ place, onChoose }: { place: Place; onChoose: (place: Place) => void }) {
  return (
    <Pressable style={styles.row} onPress={() => onChoose(place)}>
      <View style={styles.mark}>
        <Feather name="map-pin" size={14} color={colors.accent} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.name} numberOfLines={1}>
          {place.name}
        </Text>
        {place.subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {place.subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  title: { fontFamily: type.serif, fontSize: 18, color: colors.ink },
  done: { fontSize: 15, fontWeight: "600", color: colors.accent },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm,
    backgroundColor: colors.paperRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: spacing.md,
  },
  input: { flex: 1, paddingVertical: 9, fontSize: 15, color: colors.ink },
  spinner: { marginTop: spacing.md },
  note: { ...type.caption, paddingHorizontal: spacing.lg, paddingTop: spacing.md, color: colors.inkFaint },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 3,
  },
  mark: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1 },
  name: { fontSize: 15, color: colors.ink },
  subtitle: { fontSize: 12, color: colors.inkFaint, marginTop: 1 },
  remove: { alignItems: "center", paddingVertical: spacing.lg },
  removeText: { ...type.caption, color: colors.danger },
  // A list's name in the sheet, set as the composer's section labels are.
  heading: {
    fontFamily: type.mono,
    fontSize: 10,
    letterSpacing: 2.4,
    textTransform: "uppercase",
    color: colors.inkFaint,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xs,
  },
  // The current-location row, a little apart from the photograph's places above it.
  rowAfter: { marginTop: spacing.sm },
  link: { color: colors.accent, textDecorationLine: "underline" },
  notice: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  // The notice's own label: in line with its words, which the notice's margin already sets in.
  noticeLabel: { paddingHorizontal: 0, paddingTop: 0 },
  noticeBody: { ...type.caption, color: colors.inkSoft, marginTop: spacing.xs },
  noticeFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.sm },
});
