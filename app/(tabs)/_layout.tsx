import React, { useRef } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Redirect, useRouter, useSegments } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import Feather from "@expo/vector-icons/Feather";
import { HeaderBackButton } from "@react-navigation/elements";
import { fetchUnreadMessageCount } from "@/api/messages";
import { PostHeader } from "@/components/post/PostHeader";
import { darkroomAvailable } from "@/darkroom/source";
import { SwipeTabs } from "@/navigation/SwipeTabs";
import { useTabSwipeEnabled } from "@/utils/tabSwipe";
import { keepPagerToOneFinger } from "@/utils/pagerTouches";
import { colors, spacing, type } from "@/theme";
import { useSession } from "@/providers/SessionProvider";
import { emitHomeAgain } from "@/utils/homeRefresh";
import { emitPostAgain } from "@/post/again";
import { emitTabAgain } from "@/navigation/tabAgain";
import { emitSearchBack, tabs, useSearchBackHint } from "@/navigation/searchBack";
import { usePushRegistration } from "@/utils/push";
import { usePresence } from "@/utils/presence";
import { useDayNotices } from "@/memories/dayNotices";
import { useFeedBackground } from "@/utils/feedPaper";
import { useNameTitleStyle } from "@/utils/nameFace";

/**
 * Home / Search / Post / Activity / Profile — nothing else.
 *
 * The five live in a pager, so they can be swiped between as well as
 * tapped. The bar sits at the bottom and keeps the flat, hairline look of
 * the rest of the app: icons only, no indicator, no ripple.
 */
export default function TabsLayout() {
  const { session, profile, profileLoaded } = useSession();
  const insets = useSafeAreaInsets();
  // Held still while a screen owns a sideways drag of its own: a magnified timeline, and the Post
  // tab while it is in front, whose own pager slides from Recent to the Memory Room.
  const swipeEnabled = useTabSwipeEnabled();
  // Two fingers are a pinch, never a swipe: the pager is told so as soon as
  // it is on screen, before any pinch can begin. See src/utils/pagerTouches.
  const root = useRef<View>(null);
  const toldPager = useRef(false);
  // An approved member on a real phone: the token filed, once the phone allows notices. Nothing is asked here.
  usePushRegistration(session?.user?.id, profileLoaded && profile?.status === "approved");
  // That the member opened the app today, once a UTC day, for the admins' totals.
  usePresence(session?.user?.id, profileLoaded && profile?.status === "approved");
  // On this day from this iPhone, when the member turned it on: not known until the profile is read.
  useDayNotices(session?.user?.id, profileLoaded ? profile?.status === "approved" : null);
  // Editorial (Preview): while Home is in front, the tab bar is on the feed's paper too.
  const paper = useFeedBackground();
  // While Search is in front, VoiceOver's escape (the two-finger scrub) does what Search's back arrow
  // does, wherever VoiceOver is: the header, the page and the tab bar are all inside this view, and
  // iOS hands the escape up from the element in focus to the first view that takes it. On the other
  // tabs nothing here takes it, as before.
  const segments = useSegments() as string[];
  const searchInFront = segments[0] === "(tabs)" && segments[1] === "search";
  const searchBack = useSearchBack();

  if (session === null) return <Redirect href="/(gate)/landing" />;
  if (profileLoaded && profile?.status !== "approved") {
    return <Redirect href="/(gate)/pending" />;
  }

  return (
    <View
      ref={root}
      style={styles.root}
      onAccessibilityEscape={searchInFront ? searchBack : undefined}
      onLayout={() => {
        if (toldPager.current) return;
        toldPager.current = true;
        keepPagerToOneFinger(root.current).then((told) => {
          // Not found yet: let the next layout try again.
          if (!told) toldPager.current = false;
        });
      }}
    >
      <TabHeader username={profile?.username} userId={session?.user?.id ?? ""} />
      <SwipeTabs
        tabBarPosition="bottom"
        // Screens mount as they are first reached; neighbours preload so a
        // swipe never lands on an empty page.
        screenOptions={{
          swipeEnabled,
          lazy: true,
          lazyPreloadDistance: 1,
          tabBarShowLabel: false,
          tabBarShowIcon: true,
          // Typed as strings by React Navigation, but resolved by the
          // platform: dynamic colours pass straight through processColor.
          tabBarActiveTintColor: colors.ink as unknown as string,
          tabBarInactiveTintColor: colors.inkFaint as unknown as string,
          tabBarPressColor: "transparent",
          tabBarPressOpacity: 1,
          tabBarIndicatorStyle: styles.indicator,
          tabBarItemStyle: styles.barItem,
          tabBarStyle: [styles.bar, { paddingBottom: insets.bottom }],
          sceneStyle: { backgroundColor: colors.paper },
        }}
        // Which tab is in front, and which was before it, for Search's back
        // arrow (src/navigation/searchBack.ts): told each time a tab comes
        // into focus, by a tap, a swipe or a link alike.
        screenListeners={({ route }) => ({
          focus: () => tabs.shown(route.name),
        })}
      >
        <SwipeTabs.Screen
          name="index"
          options={{
            title: "Home",
            tabBarIcon: ({ color }) => <Feather name="home" size={23} color={color} />,
            tabBarStyle: [styles.bar, { paddingBottom: insets.bottom }, paper],
          }}
          // Tapping Home while already on Home is "again": the feed goes
          // back to the top and asks for what is new. From any other tab it
          // is plain navigation, untouched.
          listeners={({ navigation }) => ({
            tabPress: () => {
              if (navigation.isFocused()) emitHomeAgain();
            },
          })}
        />
        <SwipeTabs.Screen
          name="search"
          options={{
            title: "Search",
            tabBarIcon: ({ color }) => <Feather name="search" size={23} color={color} />,
          }}
          // Tapping Search, Activity or Profile while already on it is
          // "again" too, and goes back to the top of the page, as Home's
          // does (src/navigation/tabAgain.ts). From any other tab it is
          // plain navigation, untouched.
          listeners={({ navigation }) => ({
            tabPress: () => {
              if (navigation.isFocused()) emitTabAgain("search");
            },
          })}
        />
        <SwipeTabs.Screen
          name="create"
          options={{
            title: "Post",
            tabBarIcon: ({ color }) => <Feather name="plus-square" size={23} color={color} />,
          }}
          // Tapping Post while already on Post is "again", as Home's is:
          // Recent, the roll back to the top and the newest photograph selected.
          listeners={({ navigation }) => ({
            tabPress: () => {
              if (navigation.isFocused()) emitPostAgain();
            },
          })}
        />
        <SwipeTabs.Screen
          name="activity"
          options={{
            title: "Activity",
            tabBarIcon: ({ color }) => <Feather name="heart" size={23} color={color} />,
          }}
          listeners={({ navigation }) => ({
            tabPress: () => {
              if (navigation.isFocused()) emitTabAgain("activity");
            },
          })}
        />
        <SwipeTabs.Screen
          name="profile"
          options={{
            title: "Profile",
            tabBarIcon: ({ color }) => <Feather name="user" size={23} color={color} />,
          }}
          // Whichever of the profile's views is showing: the grid, the
          // timeline, the eras, the places, the map's sheet or the movie.
          listeners={({ navigation }) => ({
            tabPress: () => {
              if (navigation.isFocused()) emitTabAgain("profile");
            },
          })}
        />
      </SwipeTabs>
    </View>
  );
}

/** Titles for the five tabs, keyed by route segment. */
const TITLES: Record<string, string> = {
  search: "Search",
  create: "Post",
  activity: "Activity",
};

/**
 * The pager has no header of its own, so the tabs share one. Home flies the
 * wordmark; the profile flies the member's username. The Post tab, where
 * there is a Memory Room, flies its two pages, RECENT and MEMORY ROOM
 * (`PostHeader`), in the title's place: the title stays, unseen, so the
 * header is the same height on every tab and nothing under it moves as the
 * tabs change, and the two words stand in the owner's mock's band, which
 * reaches 20 points below the header into the Post tab's own top. The
 * header is drawn over the tabs for that.
 */
function TabHeader({ username, userId }: { username?: string; userId: string }) {
  const router = useRouter();
  // Typed loosely on purpose: the tab is whatever segment follows "(tabs)".
  // The segments follow whatever is in front, so while a screen is pushed
  // over the tabs (a gallery, Settings, a profile) this header, still drawn
  // underneath through the slide and the swipe back, keeps the tab it was.
  const segments = useSegments() as string[];
  const lastTab = useRef("index");
  if (segments[0] === "(tabs)") lastTab.current = segments[1] ?? "index";
  const tab = lastTab.current;
  const insets = useSafeAreaInsets();
  // Editorial (Preview): Home's bar is on the feed's paper; the other tabs keep the app's.
  const paper = useFeedBackground();

  const title = tab === "profile" ? username ?? "Profile" : TITLES[tab] ?? null;
  // Editorial (Preview): the Profile tab's title, the member's username, in the names' face, as every bar titled
  // with a username is; any other title, and the tab's before the username is known, keeps the serif. The face's
  // line is taller than the serif's, so the title gives the difference back to the bar's padding, and the bar keeps
  // the height it has on every other tab. Both lines grow with the reader's text size (the phone scales a set line
  // height by it, as it scales the serif's own line), so what is given back grows with it, at any size of text.
  const titleStyle = useNameTitleStyle(tab === "profile" && username != null);
  const { fontScale } = useWindowDimensions();
  const nameTitle = titleStyle.fontSize !== styles.headerTitle.fontSize ? { marginVertical: styles.nameTitle.marginVertical * fontScale } : undefined;
  const pages = tab === "create" && darkroomAvailable();

  // Messages hang off the feed, the way a letter tray sits beside a desk —
  // not a tab of their own, since they aren't a place you browse.
  const unread = useQuery({
    queryKey: ["unread-messages", userId],
    queryFn: () => fetchUnreadMessageCount(userId),
    enabled: Boolean(userId),
  });

  return (
    <View style={[styles.header, tab === "index" && paper, { paddingTop: insets.top + spacing.sm }]}>
      {title === null ? (
        <Text style={styles.wordmark}>VINTAGE</Text>
      ) : (
        <Text
          style={[styles.headerTitle, titleStyle, nameTitle, pages && styles.unseen]}
          accessibilityElementsHidden={pages}
          importantForAccessibility={pages ? "no-hide-descendants" : "auto"}
        >
          {title}
        </Text>
      )}
      {pages ? <PostHeader /> : null}
      {tab === "search" ? <SearchBack top={insets.top + spacing.sm} /> : null}
      {tab === "index" ? (
        <Pressable
          style={styles.headerAction}
          hitSlop={10}
          onPress={() => router.push("/messages")}
          accessibilityLabel="Messages"
        >
          <Feather name="send" size={20} color={colors.ink} />
          {(unread.data ?? 0) > 0 ? <View style={styles.badge} /> : null}
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Search's way back, where every pushed screen has its chevron, and drawn as theirs is. Every back
 * arrow a member sees once signed in is the stack header's (app/_layout.tsx: the bare chevron, in
 * ink), the member's page and the gallery Search opens among them; so this one is React Navigation's
 * own drawing of that chevron (HeaderBackButton, bare, in ink), the same mark at the same weight and
 * size, set where the header sets it, 8 points in from the edge (past the safe area on its side), and
 * centred on the title's line, under the status bar, above the search field. Search, a member, back,
 * and back again: one chevron in one place, not two. The chevron is the picture only; the press is
 * this button's, and it dims under a finger as the header's chevron does.
 *
 * The page decides what back means (src/navigation/searchBack.ts): a search under way is put away; at
 * Search's start, back is the tab the member came from. The hint says which, before the tap, to a
 * member listening with VoiceOver: "Clears the search.", or "Goes back to Profile.", and so on.
 * VoiceOver's escape does the same while Search is in front (TabsLayout).
 *
 * To check on TestFlight: iOS 26 draws the header's buttons on glass, and this chevron is drawn bare.
 */
function SearchBack({ top }: { top: number }) {
  const insets = useSafeAreaInsets();
  const hint = useSearchBackHint();
  const back = useSearchBack();
  return (
    <Pressable
      style={({ pressed }) => [styles.headerBack, { top, left: insets.left }, pressed && styles.headerBackPressed]}
      hitSlop={14}
      onPress={back}
      accessibilityRole="button"
      accessibilityLabel="Back"
      accessibilityHint={hint}
    >
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <HeaderBackButton displayMode="minimal" tintColor={colors.ink as unknown as string} />
      </View>
    </Pressable>
  );
}

/**
 * Back from Search, from its arrow or VoiceOver's escape: the page says what it means and does it
 * (src/navigation/searchBack.ts); with no page there to answer, the header goes Home itself.
 */
function useSearchBack(): () => void {
  const router = useRouter();
  return () => {
    if (!emitSearchBack()) router.navigate("/(tabs)");
  };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  header: {
    backgroundColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: spacing.sm,
    // Over the tabs: the Post tab's two words reach below it.
    zIndex: 1,
  },
  wordmark: { ...type.wordmark, fontSize: 20, letterSpacing: 4 },
  headerAction: { position: "absolute", right: spacing.lg, bottom: spacing.sm },
  // From the title's top to its foot, the chevron centred on its line at any size of text; the chevron's
  // own box is the stack's, a little taller than the line, and reaches past it evenly above and below.
  headerBack: { position: "absolute", bottom: spacing.sm, justifyContent: "center" },
  // As the stack header's chevron dims under a finger (React Navigation's header buttons: 0.3).
  headerBackPressed: { opacity: 0.3 },
  badge: {
    position: "absolute",
    top: -1,
    right: -2,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.badge,
  },
  headerTitle: { fontFamily: type.serif, fontSize: 17, color: colors.ink },
  // Editorial (Preview): half the difference between the line the names' face is set on in a title (28) and the
  // serif's at 17 (19.32, Georgia's 1.136 of it, on the iPhone), above and below, at the default size of text;
  // TabHeader scales it with the reader's. (On the web, where the serif's line is the browser's own serif's, 19.5
  // to 20 pt, the Profile tab's bar is up to two thirds of a point shorter than the others.)
  nameTitle: { marginVertical: -4.34 },
  unseen: { opacity: 0 },
  bar: {
    backgroundColor: colors.paper,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    elevation: 0,
    shadowOpacity: 0,
  },
  barItem: { paddingVertical: spacing.sm + 2 },
  indicator: { height: 0 },
});
