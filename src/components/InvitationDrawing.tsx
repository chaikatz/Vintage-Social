import React from "react";
import { Platform, StyleSheet, View, useColorScheme } from "react-native";
import { Image, type ImageContentPosition } from "expo-image";

/**
 * The owner's pencil drawing of an evening in a ballroom (the diners, the
 * dancers, the band, the blossom and the long pool), printed on the paper
 * card: its white is the card's own cream (light.paperRaised) and every
 * stroke is as faint as it was drawn. 1300 pixels across, enough for the
 * card at @3x on the widest iPhone.
 */
const ON_PAPER = require("../../assets/brand/invitation-ballroom.jpg");
/**
 * The same drawing for the black print: its strokes in white, faint, on the
 * black print's card (dark.paperRaised), so the scene reads as a silverpoint
 * rather than as a pale picture laid over black.
 */
const ON_BLACK = require("../../assets/brand/invitation-ballroom-dark.jpg");
/**
 * The same drawing printed on the page itself rather than on the card: its
 * white is the page's paper (light.paper), and on the black print the
 * strokes are white at the card's strength on the page's black
 * (dark.paper). A page is a whole screen held upright, so these are the
 * drawing's 1484 pixels enlarged once to 1800 (the website's invitation
 * page lies on the same light print).
 */
const PAGE_ON_PAPER = require("../../assets/brand/invitation-ballroom-page.jpg");
const PAGE_ON_BLACK = require("../../assets/brand/invitation-ballroom-page-dark.jpg");

/** Each stock the drawing is printed on, in its two prints. */
const PRINTS = {
  card: { paper: ON_PAPER, black: ON_BLACK },
  page: { paper: PAGE_ON_PAPER, black: PAGE_ON_BLACK },
} as const;

/**
 * Where the drawing is held when it is cut to fit. The card is nearly the
 * drawing's own shape, so it is centred. A page held upright is far
 * narrower: it gives way on the left (the blossom and the pool) and keeps
 * the dancers, the band and the couple at their table, a little below the
 * middle, as the website's invitation page does (api/invite.ts).
 */
const HELD: Record<keyof typeof PRINTS, ImageContentPosition> = {
  card: "center",
  page: { left: "78%", top: "60%" },
};

/**
 * The drawing behind an invitation card, edge to edge, under everything the
 * card says: laid in the card's padding box as its first child, held to the
 * card's corners, and taking no touches and no room. Both prints ship in the
 * app and are required once, with the module; each is printed on the card's
 * own colour, so until the drawing is decoded the card shows its plain stock,
 * never a white flash, and nothing moves when it arrives.
 *
 * `on="page"` lays it behind a whole page instead (the invitation a link
 * opens, app/(gate)/invite.tsx): the page's first child, under the page's
 * scrolling words, printed on the page's own colour for the same reason.
 *
 * It follows the print as the mark does (MarkStage): the black page is the
 * iPhone's dark appearance; every other screen reads the paper.
 *
 * Covered: on a card narrower than the drawing the sides give way a
 * little, and the couple at their table and the dancers stay.
 */
export function InvitationDrawing({ radius = 0, on = "card" }: { radius?: number; on?: keyof typeof PRINTS }) {
  const scheme = useColorScheme();
  const onBlack = Platform.OS === "ios" && scheme === "dark";
  const print = PRINTS[on];
  return (
    <View
      style={[styles.clip, { borderRadius: radius }]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={onBlack ? print.black : print.paper}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition={HELD[on]}
        transition={0}
        accessible={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { ...StyleSheet.absoluteFillObject, overflow: "hidden" },
});
