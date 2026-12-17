import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { colors, radii, spacing, type } from "@/theme";
import { admissionNameLine, admissionWords, nameParts, type ShownAdmission } from "@/utils/keys";
import { KEY_AMBER } from "./palette";

/**
 * What Reception shows after a card is read or a member is found by
 * name: their portrait, large, to compare with the face in front of the
 * host; their first name, large; the rest of the name and the key's Nº,
 * small; and one line. A member let in now reads in the ink; anything
 * else (already in, a key reported lost, a card we don't know) in a quiet
 * amber, never red, so the host says "Let me just check" and goes to the
 * list. "Next guest" clears it, and the camera reads again.
 */
export function AdmissionCard({ admission, onNext }: { admission: ShownAdmission; onNext: () => void }) {
  const words = admissionWords(admission);
  const member = admission.member;
  const nameLine = admissionNameLine(admission);
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      {member ? (
        <View style={styles.person} accessible accessibilityLabel={[member.full_name ?? member.username, nameLine].filter(Boolean).join(", ")}>
          <Avatar path={member.avatar_url} username={member.username} size={112} />
          <Text style={styles.first} numberOfLines={1} adjustsFontSizeToFit>
            {nameParts(member).first}
          </Text>
          {nameLine ? <Text style={styles.nameLine}>{nameLine}</Text> : null}
        </View>
      ) : nameLine ? (
        <Text style={styles.nameLine}>{nameLine}</Text>
      ) : null}
      <Text style={[styles.line, { color: words.attention ? KEY_AMBER : colors.ink }]}>{words.line}</Text>
      <Button title="Next guest" small onPress={onNext} style={styles.next} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: "center",
    backgroundColor: colors.paperRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  person: { alignItems: "center", alignSelf: "stretch" },
  first: { fontFamily: type.serif, fontSize: 34, color: colors.ink, textAlign: "center", marginTop: spacing.md },
  nameLine: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    color: colors.inkSoft,
    textAlign: "center",
    marginTop: spacing.xs,
  },
  line: { ...type.body, fontSize: 17, lineHeight: 23, textAlign: "center", marginTop: spacing.lg },
  next: { alignSelf: "stretch", marginTop: spacing.lg },
});
