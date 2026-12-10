import React, { useState } from "react";
import { Platform, StyleSheet, Text } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { GateLayout, GateHeading } from "@/components/gate/GateLayout";
import { GateField } from "@/components/gate/GateField";
import { GateButton } from "@/components/gate/GateButton";
import { colors, spacing, type } from "@/theme";
import {
  LINK_SPENT,
  leaveAfterNewPassword,
  linkSpent,
  onAnIPhone,
  resetAppLink,
  resetLinkParams,
  setNewPassword,
} from "@/api/password";
import { validatePassword } from "@/utils/validation";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { enterApp } from "@/providers/SessionProvider";

// A page at the door that breaks breaks only itself, not the whole app.
// There is no header and no tab bar here, so the way back is on the page
// (src/navigation/Recover.tsx): to the page before, or to Home, whose
// guard sends anyone not yet let in to the door or the waiting room.
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** The link was cut short, or was never one of ours. */
const INCOMPLETE = "This link isn’t complete. Ask for a new one: Sign in, then Forgot your password?";

/**
 * Choose a new password (1.3), opened by the link in the email Forgot your
 * password? sends: in the app on an iPhone that has 1.3 (a universal link,
 * or vintage://new-password from the website), and on the website anywhere
 * else. Opening the page checks nothing; the token is spent only when Save
 * it is pressed (src/api/password.ts), so a mail scanner that opened the
 * link first has not used it up.
 */
export default function NewPassword() {
  const router = useRouter();
  const tokenHash = resetLinkParams(useLocalSearchParams());
  const web = Platform.OS === "web";
  // The hand-off to the app is offered only on a phone that may have it: on a computer it would be untrue, and fail.
  const phone = web && typeof navigator !== "undefined" && onAnIPhone(navigator.userAgent);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [errors, setErrors] = useState<{ password?: string | null; again?: string | null }>({});
  const [busy, setBusy] = useState(false);
  const [spent, setSpent] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (!tokenHash) return;
    const next = {
      password: validatePassword(password),
      again: password === again ? null : "The two passwords aren’t the same.",
    };
    setErrors(next);
    if (next.password || next.again) return;
    setBusy(true);
    try {
      await setNewPassword(tokenHash, password);
      if (web) {
        await leaveAfterNewPassword();
        setDone(true);
        return;
      }
      showAlert("Your password is changed");
      await enterApp();
    } catch (err) {
      if (linkSpent(err)) {
        setSpent(true);
        return;
      }
      showAlert(
        "Couldn’t change the password",
        errorMessage(err, "Your password is as it was. Check your connection and try again."),
      );
    } finally {
      setBusy(false);
    }
  };

  const toSignIn = () => router.replace("/(gate)/sign-in");

  if (!tokenHash || spent) {
    return (
      <GateLayout>
        <GateHeading eyebrow="Members" title="Choose a new password" blurb={spent ? LINK_SPENT : INCOMPLETE} />
        <GateButton title="Sign in" variant="outline" onPress={toSignIn} />
      </GateLayout>
    );
  }

  if (done) {
    return (
      <GateLayout>
        <GateHeading
          eyebrow="Members"
          title="Choose a new password"
          blurb="Your password is changed. Sign in with it in VINTAGE."
        />
      </GateLayout>
    );
  }

  return (
    <GateLayout>
      <GateHeading eyebrow="Members" title="Choose a new password" blurb="At least 8 characters." />

      {/* The website on an iPhone only: the same link, in the app, for a phone that has it
          (the small page that hands the link to the app). Never on a computer. */}
      {phone ? (
        <Text style={styles.handoff}>
          Have VINTAGE on this phone?{" "}
          <Text
            style={styles.handoffLink}
            accessibilityRole="link"
            onPress={() => window.location.assign(resetAppLink(tokenHash))}
          >
            Open it there.
          </Text>
        </Text>
      ) : null}

      <GateField
        label="New password"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        passwordRules="minlength: 8;"
      />
      <GateField
        label="The same again"
        value={again}
        onChangeText={setAgain}
        error={errors.again}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        passwordRules="minlength: 8;"
      />

      <GateButton title="Save it" variant="solid" onPress={submit} loading={busy} />
    </GateLayout>
  );
}

const styles = StyleSheet.create({
  handoff: {
    fontFamily: type.serif,
    fontSize: 13,
    lineHeight: 20,
    color: colors.inkSoft,
    textAlign: "center",
    marginBottom: spacing.xl,
  },
  handoffLink: { textDecorationLine: "underline", color: colors.ink },
});
