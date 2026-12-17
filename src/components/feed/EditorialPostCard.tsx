import React from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import Feather from "@expo/vector-icons/Feather";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { colors, spacing, type } from "@/theme";
import { PRINT_WIDTH, exportLabelText, exportLayout, type TextBox } from "@/utils/exportLayout";
import { paperStyle, useFeedPaper } from "@/utils/feedPaper";
import { postedAgo, postedAgoSpoken } from "@/utils/time";
import { useMinute } from "@/utils/useMinute";
import { mentionedUsernames } from "@/utils/mentions";
import { nameActions, nameFromAction } from "@/utils/nameActions";
import { nameStyle } from "@/utils/nameFace";
import { LIKES_HINT, likesLine } from "@/utils/ownLikes";
import { yearsAgoWords } from "@/utils/feedMemories";
import { Avatar } from "../Avatar";
import { MentionText, NameEdge, NameLink } from "../MemberText";
import { INLINE_COMMENTS, PostCard } from "../PostCard";
import { PostMedia } from "../PostMedia";
import { authorShown, withAuthors } from "../hiddenAuthors";

/** Exactly PostCard's props: a feed hands either card the same ones. */
type Props = React.ComponentProps<typeof PostCard>;

/**
 * Editorial (Preview): each post set out as a print, the way a photograph
 * leaves VINTAGE (see src/components/ExportCard.tsx). Home and the gallery
 * draw it in place of PostCard when the member chooses it in Settings (see
 * src/utils/feedLayout.ts); nothing else does.
 *
 * Above the picture, where the original card has them, the member's
 * picture and name, and the "…" at the end of that line. Then the picture
 * on the paper inside the print's margins, the print's hairline under it
 * and the print's label under that. The label keeps its right-hand side as
 * it is struck, where and when, in the typewriter face; the wordmark's
 * place on the left goes to the three buttons. No counts and no number. Then the caption after the member's name, the
 * way a comment is written, the newest comments, and last of all when it
 * went up.
 *
 * Only the print keeps the print's margins. Everything said around it —
 * the member, the buttons, the label, the words — is set where Instagram
 * sets it: from one edge, the same distance in from the screen's side
 * (EDGE), and one post follows another as closely as there. Between them
 * is nothing but the paper chosen in Settings (see src/utils/feedPaper.ts).
 *
 * Nothing here decides anything. A like goes through the very same steps
 * as PostCard's, the double tap is PostMedia's, and the name, the "…" and
 * the comments call what the screen passes in.
 *
 * The count of likes is the author's alone (src/utils/ownLikes.ts): under
 * your own photograph, just under the label, how many liked it, which
 * opens who did, or "No likes yet" in its place; under anyone else's,
 * nothing, as before.
 *
 * A memory (Home's alone, src/utils/feedMemories.ts) says so in the
 * label's typewriter capitals, "ONE YEAR AGO TODAY", set against the
 * right edge just over the photograph's top right corner, and lies on a
 * slightly warmer sheet between two hairlines of gold. Nothing else about
 * it changes: it is liked, commented on, opened and played as any post.
 *
 * Its member, its label and its caption are pieces of their own
 * (PrintMember, PrintLabel, PrintCaption), drawn as well by the card of a
 * post still on its way up (src/components/feed/EditorialPendingCard.tsx),
 * so that card is this one, line for line, until the post is.
 */
export const EditorialPostCard = React.memo(function EditorialPostCard({
  post,
  viewerId,
  likedByMe,
  onToggleLike,
  onOpenComments,
  onCommentLongPress,
  onOpenProfile,
  onMore,
  onShare,
  onOpenLikes,
  comments,
  active = true,
  warm = true,
  frameOnly = false,
  standIn = false,
  priority = "normal",
  surface = "feed",
  yearsAgo,
}: Props) {
  const like = (next: boolean) => {
    if (next && !likedByMe) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (next !== likedByMe) onToggleLike(post, next);
  };

  const paper = paperStyle(useFeedPaper());
  // A post whose author row-level security keeps back names nobody: drawn as
  // nothing, as PostCard draws it (src/components/hiddenAuthors.ts). After the
  // hooks, so they are called in the same order on every draw, and before
  // anything reads a name, the label's words among them.
  if (!authorShown(post)) return null;

  const preview = withAuthors(comments ?? []).slice(-INLINE_COMMENTS);
  // Your own photograph's count (or "No likes yet", in the same place); nothing on anyone else's.
  const likes = likesLine(post, viewerId, post.like_count);

  return (
    <View style={[styles.card, paper, yearsAgo != null && styles.memory]} testID="editorial-post-card">
      {/* The member, as the original card has them: their picture and name, which open their profile, and the "…". */}
      <View style={styles.header}>
        <PrintMember post={post} onOpenProfile={onOpenProfile} />
        <Pressable
          style={[styles.button, styles.more]}
          onPress={() => onMore(post)}
          accessibilityRole="button"
          accessibilityLabel="Post options"
        >
          <Feather name="more-horizontal" size={DOTS} color={colors.inkSoft} />
        </Pressable>
      </View>

      {/* A print has no frame: the picture lies on the paper inside the print's margins, without the hairlines PostMedia draws across a full-width feed. The hairline under it runs edge to edge with the words. */}
      <View style={styles.print}>
        {/* A memory's words, over the photograph's top right corner, inside the print's margins. */}
        {yearsAgo != null ? <MemoryWords years={yearsAgo} /> : null}
        <PostMedia
          post={post}
          onDoubleTap={() => like(true)}
          active={active}
          recyclingKey={post.id}
          warm={warm}
          frameOnly={frameOnly}
          standIn={standIn}
          priority={priority}
          surface={surface}
          bare
        />

      </View>

      <View style={styles.rule} />

      {/* The label: the buttons where the wordmark was, `MILAN / OCTOBER 28, 2026` on the right. */}
      <PrintLabel post={post}>
        <View style={styles.actions}>
          <Pressable
            style={styles.button}
            onPress={() => like(!likedByMe)}
            accessibilityRole="button"
            accessibilityLabel={likedByMe ? "Unlike" : "Like"}
          >
            {/* Feather has no solid heart, so the filled state borrows one. */}
            {likedByMe ? (
              <MaterialCommunityIcons name="heart" size={22} color={colors.like} />
            ) : (
              <Feather name="heart" size={ICON} color={colors.ink} />
            )}
          </Pressable>
          <Pressable
            style={styles.button}
            onPress={() => onOpenComments(post)}
            accessibilityRole="button"
            accessibilityLabel="Comments"
          >
            <Feather name="message-circle" size={ICON} color={colors.ink} />
          </Pressable>
          {onShare ? (
            <Pressable
              style={styles.button}
              onPress={() => onShare(post)}
              accessibilityRole="button"
              accessibilityLabel="Send to"
            >
              <Feather name="send" size={ICON - 2} color={colors.ink} />
            </Pressable>
          ) : null}
        </View>
      </PrintLabel>

      {/* The count is the author's alone; on anyone else's photograph there is no line at all. */}
      {likes ? (
        likes.opens ? (
          <Pressable
            onPress={() => onOpenLikes?.(post)}
            disabled={!onOpenLikes}
            hitSlop={LIKES_SLOP}
            accessibilityRole="button"
            accessibilityLabel={likes.label}
            accessibilityHint={LIKES_HINT}
          >
            <Text maxFontSizeMultiplier={LABEL_CAP} style={styles.likes}>
              {likes.text}
            </Text>
          </Pressable>
        ) : (
          <Text maxFontSizeMultiplier={LABEL_CAP} style={[styles.likes, styles.noLikes]} accessibilityLabel={likes.label}>
            {likes.text}
          </Text>
        )
      ) : null}

      <PrintCaption post={post} onOpenProfile={onOpenProfile} />

      {preview.map((c) => (
        <Pressable
          key={c.id}
          onPress={() => onOpenComments(post)}
          // Held, the comment's own menu, and Comments is not opened on release.
          onLongPress={onCommentLongPress ? () => onCommentLongPress(c) : undefined}
          // To VoiceOver the line is one element: a double tap opens Comments, never a name
          // under the middle of it; its names are its actions (src/utils/nameActions.ts).
          onAccessibilityTap={() => onOpenComments(post)}
          accessibilityActions={nameActions([c.author.username, ...mentionedUsernames(c.body)])}
          onAccessibilityAction={(e) => {
            const username = nameFromAction(e.nativeEvent.actionName);
            if (username) onOpenProfile(username);
          }}
        >
          <Text style={styles.comment} numberOfLines={2}>
            {/* A name, or an @name, opens its member's page; held, the comment's menu, as the rest of the line. */}
            <NameEdge name={c.author.username} size={WORDS} />
            <NameLink
              username={c.author.username}
              onOpenProfile={onOpenProfile}
              onLongPress={onCommentLongPress ? () => onCommentLongPress(c) : undefined}
              style={styles.author}
            />
            <Text style={styles.nameGap}>{NAME_GAP}</Text>
            <MentionText
              text={c.body}
              onOpenProfile={onOpenProfile}
              onLongPress={onCommentLongPress ? () => onCommentLongPress(c) : undefined}
              size={WORDS}
            />
          </Text>
        </Pressable>
      ))}

      {/* When it went up, last, under everything said about it. */}
      <PostedTime at={post.created_at} />
    </View>
  );
});

/** What the print's pieces draw of a post: one that is posted, or one still on its way up. */
interface Drawn {
  author: { username: string; avatar_url: string | null };
  caption: string | null;
  location: string | null;
  taken_at: string | null;
  created_at: string;
}

/**
 * The member over the print: their picture in a thin ring, the card's
 * paper showing between the two, and their name, which open their profile.
 */
export function PrintMember({ post, onOpenProfile }: { post: Pick<Drawn, "author">; onOpenProfile: (username: string) => void }) {
  return (
    <Pressable
      style={styles.member}
      onPress={() => onOpenProfile(post.author.username)}
      accessibilityRole="button"
      accessibilityLabel={post.author.username}
      accessibilityHint="Opens their profile"
    >
      <View style={styles.ring}>
        <Avatar path={post.author.avatar_url} username={post.author.username} size={FACE} />
      </View>
      <Text style={styles.username} numberOfLines={1}>
        {post.author.username}
      </Text>
    </Pressable>
  );
}

/**
 * The label under the rule: what it is handed on the left, where the
 * print strikes its wordmark (the buttons), and on the right, as the
 * print strikes them, the place and the date in full in the typewriter
 * face. Its `@name` is left off; the name is above the picture.
 */
export function PrintLabel({ post, children }: { post: Drawn; children: React.ReactNode }) {
  // Larger Text grows the label, up to its cap, and the right-hand lines
  // then ask for more room beside the buttons.
  const scale = Math.min(Math.max(useWindowDimensions().fontScale, 1), LABEL_CAP);
  const dateline = { flexBasis: DATELINE * scale };
  const label = exportLabelText(post, null);
  return (
    <View style={styles.label}>
      {children}

      <View style={[styles.dateline, dateline]}>
        {label.place ? (
          <Text maxFontSizeMultiplier={LABEL_CAP} style={styles.place} numberOfLines={2}>
            {label.place}
          </Text>
        ) : null}
        <Text maxFontSizeMultiplier={LABEL_CAP} style={styles.date} numberOfLines={1}>
          {label.date}
        </Text>
      </View>
    </View>
  );
}

/**
 * Where the buttons stand on the label, as wide and as tall as the three
 * of them, left as paper: a post still on its way up has nothing to like,
 * comment on or send yet, and the place and the date beside them stay
 * exactly where they will be.
 */
export function NoButtonsYet() {
  return <View style={[styles.actions, styles.noButtons]} importantForAccessibility="no-hide-descendants" />;
}

/** The caption after the member's name, the way a comment is written; nothing when there is none. */
export function PrintCaption({ post, onOpenProfile }: { post: Pick<Drawn, "author" | "caption">; onOpenProfile: (username: string) => void }) {
  return post.caption ? (
    <Text style={styles.caption}>
      {/* The name and every @name in the words open their member's page; before the name, the room its first letter reaches into. */}
      <NameEdge name={post.author.username} size={WORDS} />
      <NameLink username={post.author.username} onOpenProfile={onOpenProfile} style={styles.author} />
      <Text style={styles.nameGap}>{NAME_GAP}</Text>
      <MentionText text={post.caption} onOpenProfile={onOpenProfile} size={WORDS} />
    </Text>
  ) : null;
}

/**
 * `ONE YEAR AGO TODAY`: a memory's words, in the label's typewriter face
 * at the date's size and tracking, in capitals, a shade fainter than the
 * ink, ending at the photograph's right edge just over its corner. Read
 * aloud as they are written. They grow with Larger Text as the label does.
 */
function MemoryWords({ years }: { years: number }) {
  const words = yearsAgoWords(years);
  return (
    <Text maxFontSizeMultiplier={LABEL_CAP} style={styles.memoryWords} numberOfLines={1} accessibilityLabel={words}>
      {words}
    </Text>
  );
}

/**
 * `29m ago`: when the post went up, at the foot of the print, in the
 * label's typewriter face a shade fainter, written as it is said (in
 * capitals `29M AGO` would read as months). The posting time, not the day
 * it was taken, which the label already gives. It follows the app's one
 * clock, so it moves on by itself, and only this line is drawn again when
 * it does.
 */
function PostedTime({ at }: { at: string }) {
  const now = new Date(useMinute());
  return (
    <Text
      maxFontSizeMultiplier={LABEL_CAP}
      style={styles.posted}
      numberOfLines={1}
      accessibilityLabel={postedAgoSpoken(at, now)}
    >
      {postedAgo(at, now)}
    </Text>
  );
}

/**
 * The print as it is struck, at its own width. The feed takes its margins
 * as fractions of the width, and its label as it is set there: the same
 * sizes, in points, the same tracking and the same leading.
 */
export const PRINT = exportLayout(1, "print", PRINT_WIDTH);

/** A length on the print as a share of its width: the card is the print at the screen's width. */
function share(length: number): `${number}%` {
  return `${Math.round((length / PRINT_WIDTH) * 10000) / 100}%`;
}

/** One line of the label, as the print sets it. */
export function line(box: TextBox) {
  return {
    fontFamily: type.mono,
    fontSize: box.size,
    letterSpacing: box.spacing,
    lineHeight: Math.round(box.size * 1.35 * 100) / 100,
  };
}

/** The side of a button: Apple's smallest comfortable target. */
const TARGET = 44;

/** The buttons on the label: like, comment and send, as Home and the gallery give every post. */
const BUTTONS = 3;

/**
 * The line under your own photograph's label: its count of likes, or "No
 * likes yet", at one height either way, so the first like changes the
 * words and not the card. A post on its way up says what it is doing in
 * the same line (EditorialPendingCard), so it is the same height too.
 */
export const LIKES_LINE = 18;

/**
 * The count's reach past its line, the owner's way into who liked it: the
 * line is 18 points with nothing above or below, so 13 more each way
 * make the 44 a finger needs (TARGET), and nothing on the card moves. A
 * touch that also lands on the caption under it goes to the caption, the
 * later of the two.
 */
const LIKES_SLOP = { top: (TARGET - LIKES_LINE) / 2, bottom: (TARGET - LIKES_LINE) / 2, left: 6, right: 6 } as const;

/** The buttons' outline size. */
const ICON = 21;

/** The "…", a little smaller; Feather's three dots span three quarters of its width. */
const DOTS = 18;

/** The member's picture, the size the original card gives it. */
const AVATAR = 34;

/**
 * The member's picture inside AVATAR: a 28 pt circle, then 2 pt of the
 * card's paper, then a 1 pt ring in nameInk (34 = 28 + 2 * 2 + 2 * 1), so
 * the row is the height it was.
 */
const FACE = 28;
const RING_WIDTH = 1;

/**
 * Between a name and the words after it in the caption and the comments,
 * 4 pt: a three-per-em space (a third of an em) set at 12 pt.
 */
const NAME_GAP = "\u2004";

/**
 * The caption's and the comments' words, 12.5 pt, and with them the
 * members' names, in Cormorant Garamond Bold Italic at the size that
 * matches them, 16 pt (nameStyle in src/utils/nameFace.ts, which every
 * username the app draws under Editorial follows): the owner's restyle (24
 * November), set a size up from 11 and 14 the same day, in the bold once
 * the owner had seen build 56.
 */
const WORDS = 12.5;
const NAME = nameStyle(WORDS);

/**
 * How far the label's typewriter lines grow with Larger Text. At twice
 * their size the longest date still fits across a 320 pt screen, on a
 * line of its own under the buttons; any larger and it would not. The line
 * of likes and the line under the caption grow as far, and no further, as
 * does the line a post on its way up shows in the place of the likes
 * (EditorialPendingCard), so the hand-off keeps its height at every size.
 */
export const LABEL_CAP = 2;

/**
 * The narrowest the right-hand lines are set: the longest date there is,
 * SEPTEMBER 30, 2026, in a face whose every letter is 0.6 of its size
 * wide. With less room beside the buttons they go under them instead.
 */
const DATELINE = "SEPTEMBER 30, 2026".length * (PRINT.byline.size * 0.6 + PRINT.byline.spacing);

/** The space between the picture and the rule, and between the label's lines. */
const GAP = PRINT.rule.y - (PRINT.photo.y + PRINT.photo.height);
const BETWEEN = PRINT.byline.y - (PRINT.place.y + PRINT.place.height);

/**
 * Where Instagram sets what is around a post: the member's picture, the
 * first button and every line of words start this far in from the left of
 * the screen, and the "…" and the label end this far in from the right.
 */
export const EDGE = 12;

/** Where the label's first line starts under the rule; the buttons' outlines start there too. */
const LABEL_TOP = PRINT.place.y - PRINT.rule.y;

/** The paper under one post's last line, and over the next one's row: together about Instagram's gap. */
const FOOT = 14;
const HEAD = 4;

/** How far a target reaches past its outline on each side. */
const INSET = (TARGET - ICON) / 2;

/** Between a memory's words and the top of its photograph. */
const MEMORY_OVER = 6;

/** The paper between a memory's sheet and the post under it. */
const MEMORY_GAP = spacing.sm;

const styles = StyleSheet.create({
  // A sheet of the paper, a little of it above the member's row and a
  // little under the last line, where the next post begins, about as
  // close as Instagram's. The paper itself is the one chosen (see `paper`).
  card: {
    paddingTop: HEAD,
    paddingBottom: FOOT,
  },
  // A memory: the same sheet on the wash, a shade warmer than either paper
  // (on black only just lifted), between two hairlines of the receded gold,
  // with the paper showing again under it before the next post.
  memory: {
    backgroundColor: colors.wash,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldSoft,
    marginBottom: MEMORY_GAP,
  },
  // The row ends where the member's picture does (its targets reach a
  // little past it, into the print's paper); the print then starts as far
  // under it as the hairline is under the picture.
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: EDGE,
    marginBottom: -(TARGET - AVATAR) / 2,
  },
  // Their picture starts at the edge Instagram's does.
  member: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: TARGET,
  },
  ring: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    borderWidth: RING_WIDTH,
    borderColor: colors.nameInk,
    alignItems: "center",
    justifyContent: "center",
  },
  // The member's name: Cormorant Garamond Bold Italic, 16 pt, in the name ink, with the room its letters reach into.
  username: { flexShrink: 1, ...nameStyle(WORDS, "alone"), color: colors.nameInk },
  // The print alone keeps the print's margins, a share of the width, and
  // the same paper over the picture as under it, before the hairline. The
  // paper itself lets a touch through to the member's row under it.
  print: {
    paddingHorizontal: share(PRINT.margin),
    paddingTop: share(GAP),
    pointerEvents: "box-none",
  },
  // As far under the picture as on the print, and as wide as the words
  // under it, so the buttons and the label lie just beneath it.
  rule: {
    height: PRINT.rule.height,
    marginHorizontal: EDGE,
    marginTop: share(GAP),
    backgroundColor: colors.borderStrong,
  },
  // As the print sets its label under the rule. On a narrow screen, or
  // with large text, the right-hand lines go under the buttons, still set
  // against the right edge.
  label: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    columnGap: spacing.md,
    paddingHorizontal: EDGE,
    marginTop: LABEL_TOP,
  },
  // The outlines start level with the first line; their targets reach up
  // into the paper under the rule, and the heart's outline, not its
  // target, starts at the edge.
  actions: {
    flexDirection: "row",
    marginTop: -INSET,
    marginLeft: -INSET,
  },
  button: {
    minWidth: TARGET,
    minHeight: TARGET,
    alignItems: "center",
    justifyContent: "center",
  },
  // The buttons' own room, with nothing in it.
  noButtons: { width: BUTTONS * TARGET, height: TARGET },
  // As much paper under the last line as the buttons' targets leave under
  // their outlines, so the caption starts the same distance below either.
  dateline: {
    flexGrow: 1,
    flexShrink: 1,
    alignItems: "flex-end",
    paddingBottom: INSET,
  },
  // Tracking follows the last letter too; the words, not that space, end at the margin.
  place: {
    ...line(PRINT.place),
    textAlign: "right",
    color: colors.inkSoft,
    marginBottom: BETWEEN,
    marginRight: -PRINT.place.spacing,
  },
  date: { ...line(PRINT.byline), textAlign: "right", color: colors.inkSoft, marginRight: -PRINT.byline.spacing },
  // The date's line, in capitals, its last letter at the photograph's right edge and its foot just over the picture.
  memoryWords: {
    ...line(PRINT.byline),
    textTransform: "uppercase",
    textAlign: "right",
    color: colors.inkSoft,
    marginRight: -PRINT.byline.spacing,
    marginBottom: MEMORY_OVER,
  },
  more: {
    // The dots, not their target, end at the edge.
    marginRight: -(TARGET - DOTS * 0.75) / 2,
  },
  // The words in the app's sans at 12.5 pt, the visual height of the 16 pt italic names; the same line spacing.
  caption: {
    ...type.body,
    fontSize: WORDS,
    color: colors.ink,
    marginHorizontal: EDGE,
  },
  comment: {
    ...type.body,
    fontSize: WORDS,
    color: colors.ink,
    marginHorizontal: EDGE,
    marginTop: spacing.xs,
  },
  // Your own photograph's count, in the words' size, and "No likes yet" in
  // its place at the same height, quieter; with Larger Text both grow up to
  // LABEL_CAP, as the label does.
  likes: {
    fontSize: WORDS,
    lineHeight: LIKES_LINE,
    fontWeight: "600",
    color: colors.ink,
    paddingHorizontal: EDGE,
  },
  noLikes: { fontWeight: "400", color: colors.inkSoft },
  // A name in the caption and the comments: the header's name, as it is drawn there.
  author: { ...NAME, color: colors.nameInk },
  nameGap: { fontSize: 12 },
  // The label's typewriter face, a shade fainter than the date, in small letters.
  posted: {
    ...line(PRINT.byline),
    color: colors.inkFaint,
    paddingHorizontal: EDGE,
    paddingTop: spacing.sm - 2,
  },
});

/** The card's sheet, for the card of a post on its way up (EditorialPendingCard), which is drawn on it. */
export { styles as printStyles, WORDS };
