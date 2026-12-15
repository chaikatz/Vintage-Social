import React, { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Dimensions, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { showAlert } from "@/utils/alert";
import { Screen } from "@/components/Screen";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { readState } from "@/components/readState";
import { colors, spacing, type } from "@/theme";
import { signatureDate } from "@/utils/time";
import {
  composeParamsFor,
  discardOpened,
  libraryGranted,
  libraryQuery,
  photosFromSameNight,
  photosOnThisDay,
  type LibraryPhoto,
} from "@/utils/library";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header: a screen opened from a link has no back button
// (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * The member's own photographs, picked out of the library for a reason —
 * the rest of one night's roll, or every one from this day in earlier
 * years — laid out to choose one from. Choosing opens the darkroom on it exactly as
 * if it had come from the ordinary picker. Nothing here is uploaded; the
 * thumbnails are read straight off the phone.
 */
export default function LibraryPicker() {
  const router = useRouter();
  const { mode, iso, title } = useLocalSearchParams<{
    mode: "night" | "day";
    iso?: string;
    title?: string;
  }>();
  const [opening, setOpening] = useState<string | null>(null);

  // Kept five minutes, but read again each time the page is opened, shown
  // as it was meanwhile (`libraryQuery`): photographs may have come in
  // since (from iCloud, another device), and nothing here hears the
  // library change while it is closed.
  const photos = useQuery(
    libraryQuery(
      ["library-picker", mode, iso ?? new Date().toDateString()],
      async (): Promise<Section[]> => {
        if (!(await libraryGranted(true))) return [];
        if (mode === "night" && iso) {
          return [{ key: "night", label: signatureDate(iso), photos: await photosFromSameNight(iso, 120) }];
        }
        const days = await photosOnThisDay();
        return days.map((d) => ({
          key: String(d.yearsAgo),
          label: d.yearsAgo === 1 ? "1 year ago" : `${d.yearsAgo} years ago`,
          photos: d.photos,
        }));
      },
      5 * 60_000,
    ),
  );

  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const s of photos.data ?? []) {
      if (s.photos.length === 0) continue;
      out.push({ kind: "label", key: `label-${s.key}`, label: s.label });
      for (let i = 0; i < s.photos.length; i += 3) {
        out.push({ kind: "photos", key: `${s.key}-${i}`, photos: s.photos.slice(i, i + 3) });
      }
    }
    return out;
  }, [photos.data]);

  // One from iCloud can take a while: a member who leaves the page
  // meanwhile has it stopped, and is never followed by the editor, or by
  // an alert, wherever they went.
  const front = useRef(true);
  const openStop = useRef<AbortController | null>(null);
  // Blurred, or gone (a page leaving in front runs this as it goes).
  useFocusEffect(
    useCallback(() => {
      front.current = true;
      return () => {
        front.current = false;
        openStop.current?.abort();
      };
    }, []),
  );

  const choose = async (photo: LibraryPhoto) => {
    if (opening) return; // one tap, one darkroom
    setOpening(photo.id);
    const stop = new AbortController();
    openStop.current = stop;
    try {
      const params = await composeParamsFor(photo, { signal: stop.signal });
      // Asked as the photograph arrives: the page may have been left while it came.
      if (stop.signal.aborted || !front.current) {
        discardOpened(params?.uri);
        return;
      }
      if (!params) {
        showAlert("Couldn’t open that one", "It may still be in iCloud. Try again in a moment.");
        return;
      }
      // The library's identifier goes as libraryId, never as assetId: it is
      // read only for where the photograph was taken, and does not mark it
      // posted in the Memory Room.
      router.push({ pathname: "/compose", params: { ...params, libraryId: photo.id } });
    } finally {
      if (openStop.current === stop) openStop.current = null;
      setOpening(null);
    }
  };

  const size = (Dimensions.get("window").width - GAP * 2) / 3;

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: title ?? (mode === "night" ? "That night" : "On this day") }} />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        // A screenful first, then a few rows at a time, two screens either
        // side: a long day is not mounted and asked of Photos all at once.
        initialNumToRender={PICKER_FIRST_ROWS}
        maxToRenderPerBatch={PICKER_BATCH_ROWS}
        windowSize={PICKER_WINDOW}
        contentContainerStyle={{ gap: GAP, paddingBottom: spacing.xxl }}
        ListEmptyComponent={
          // A library that could not be read is not one with nothing from then (src/components/readState.ts).
          readState(photos) === "failed" ? (
            <LoadFailed what="your photographs" body="Try again in a moment." onRetry={() => photos.refetch()} />
          ) : photos.isFetched ? (
            <EmptyState
              title="Nothing from then"
              body="VINTAGE can only look at the photographs it has been allowed to see."
            />
          ) : (
            <ActivityIndicator style={{ marginTop: spacing.xxl }} color={colors.inkFaint} />
          )
        }
        renderItem={({ item }) =>
          item.kind === "label" ? (
            <Text style={styles.label}>{item.label}</Text>
          ) : (
            <View style={{ flexDirection: "row", gap: GAP }}>
              {item.photos.map((p) => (
                <Pressable key={p.id} onPress={() => choose(p)} style={{ width: size, height: size }}>
                  {/* Read straight off the phone at the cell's size and kept by the cell alone: never written to the app's disk cache, and never left in its memory cache, which nothing here would empty. Photos keeps its own thumbnails, so a cell scrolled back to costs little. */}
                  <Image source={p.uri} style={styles.cell} contentFit="cover" transition={60} cachePolicy="none" />
                  {opening === p.id ? (
                    <View style={styles.opening}>
                      <ActivityIndicator color={colors.onCamera} />
                    </View>
                  ) : null}
                </Pressable>
              ))}
            </View>
          )
        }
      />
    </Screen>
  );
}

const GAP = 2;
/** Rows drawn first: a screenful, with its heading, on the tallest phone. */
const PICKER_FIRST_ROWS = 8;
/** Rows drawn at a time after that. */
const PICKER_BATCH_ROWS = 4;
/** Screens kept drawn: the one in view and two either side. */
const PICKER_WINDOW = 5;

interface Section {
  key: string;
  label: string;
  photos: LibraryPhoto[];
}
type Row =
  | { kind: "label"; key: string; label: string }
  | { kind: "photos"; key: string; photos: LibraryPhoto[] };

const styles = StyleSheet.create({
  label: {
    fontFamily: type.mono,
    fontSize: 10,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: colors.inkFaint,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  cell: { flex: 1, backgroundColor: colors.paperSunken },
  opening: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(28, 25, 21, 0.45)",
  },
});
