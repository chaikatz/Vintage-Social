import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { showAlert } from "@/utils/alert";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { GateLayout, GateHeading } from "@/components/gate/GateLayout";
import { GateField } from "@/components/gate/GateField";
import { GateButton } from "@/components/gate/GateButton";
import { GateCheck } from "@/components/gate/GateCheck";
import { HouseRules } from "@/components/gate/HouseRules";
import { colors, spacing, type } from "@/theme";
import { validateEmail, validatePassword, validateUsername } from "@/utils/validation";
import { checkUsernameAvailable, submitApplication } from "@/api/membership";
import { errorMessage } from "@/utils/errorMessage";
import { useDoorClosesBehind } from "@/components/gate/useDoor";

// A page at the door that breaks breaks only itself, not the whole app.
// There is no header and no tab bar here, so the way back is on the page
// (src/navigation/Recover.tsx): to the page before, or to Home, whose
// guard sends anyone not yet let in to the door or the waiting room.
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * The application.
 *
 * Written as a letter to a person, because that is what it is — an admin
 * reads every one of these by hand. The last field is the one that decides
 * it, so it is given room rather than squeezed in at the bottom.
 */
export default function Apply() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [socialHandle, setSocialHandle] = useState("");
  const [city, setCity] = useState("");
  const [inviter, setInviter] = useState("");
  const [reason, setReason] = useState("");
  // Said, not assumed: VINTAGE is for people aged 18 and over.
  const [adult, setAdult] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  // Once Submit has been pressed, the filled-in form stays until the
  // application is sent. A try can fail after the account was made (the
  // signal goes during the portrait or the application itself), and the
  // way on is Submit again, which carries on with that account
  // (submitApplication) rather than to the waiting room, which can take an
  // invitation but not an application.
  const [tried, setTried] = useState(false);
  // Sent, the application goes in through the door as the invitation does
  // (door.ts), once, to the waiting room. Signed in before anything was
  // sent (opened by a link from inside the app), the page goes in at once.
  const goIn = useDoorClosesBehind(busy || tried);

  const pickAvatar = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });
      if (!result.canceled && result.assets[0]) setAvatarUri(result.assets[0].uri);
    } catch {
      // The picker can refuse outright (an iCloud original that would not
      // come down). The tap used to end in silence.
      showAlert("Couldn’t open that", "It couldn’t be read here. Try again in a moment, or choose another.");
    }
  };

  const submit = async () => {
    const next: Record<string, string | null> = {
      email: validateEmail(email),
      password: validatePassword(password),
      username: validateUsername(username),
      fullName: fullName.trim() ? null : "Please tell us your name.",
      reason: reason.trim().length >= 20 ? null : "A sentence or two, at least.",
      adult: adult ? null : "Please confirm you are 18 or over.",
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;

    setTried(true);
    setBusy(true);
    try {
      // With the email and password typed beside it: a try whose account
      // was made but whose answer never came back (no session was kept)
      // finds the name is its own account's, and carries on with it.
      const available = await checkUsernameAvailable(username, { email, password });
      if (!available) {
        setErrors((e) => ({ ...e, username: "That username is taken." }));
        return;
      }
      await submitApplication({
        email,
        password,
        adult: true,
        fullName,
        desiredUsername: username,
        avatarUri,
        socialHandle,
        city,
        inviter,
        reason,
      });
      await goIn();
    } catch (err) {
      showAlert("Application failed", errorMessage(err, "Your application didn’t reach us. Check your connection and try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <GateLayout>
      <GateHeading
        eyebrow="Apply"
        title="Vintage"
        script
        blurb="Tell us who you are and what you photograph. A member reads every application."
      />

      <Pressable style={styles.portrait} onPress={pickAvatar}>
        {avatarUri ? (
          <Image source={{ uri: avatarUri }} style={styles.portraitImage} contentFit="cover" />
        ) : (
          <View style={styles.portraitEmpty}>
            <Feather name="user" size={22} color={colors.inkFaint as unknown as string} />
          </View>
        )}
        <Text style={styles.portraitLabel}>
          {avatarUri ? "Change portrait" : "Add a portrait"}
        </Text>
      </Pressable>

      <GateField
        label="Name"
        value={fullName}
        onChangeText={setFullName}
        error={errors.fullName}
        autoCapitalize="words"
        autoComplete="name"
      />
      <GateField
        label="Desired username"
        value={username}
        onChangeText={setUsername}
        error={errors.username}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <GateField
        label="Email"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
      />
      <GateField
        label="Password"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        passwordRules="minlength: 8;"
      />
      <GateField
        label="Where your photographs live"
        value={socialHandle}
        onChangeText={setSocialHandle}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="@handle, or a link"
        hint="So we can see your work."
      />
      <GateField label="City" value={city} onChangeText={setCity} autoCapitalize="words" />
      {/* Asked as who the applicant knows inside, no longer who sent them. The state, submitApplication's
          inviter and the applications.inviter column keep their names. From 1.3 the admin who reads it
          sees which of the names are members' usernames; that never moves it up the list. */}
      <GateField
        label="Who do you know inside?"
        value={inviter}
        onChangeText={setInviter}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Optional"
        hint="Their usernames, if you know them."
      />

      <View style={styles.divider} />

      <GateField
        label="Why do you want to join VINTAGE?"
        value={reason}
        onChangeText={setReason}
        error={errors.reason}
        multiline
        placeholder="A sentence or two, in your own words."
      />

      <GateCheck checked={adult} onChange={setAdult} label="I am 18 or over." error={errors.adult} />

      <GateButton title="Submit application" variant="solid" onPress={submit} loading={busy} />

      <Text style={styles.footnote}>
        Applications are read by people, not machines. Nothing here is scored, ranked, or decided
        automatically.
      </Text>
      <Text style={styles.footnote}>
        By applying you agree to the{" "}
        <Text style={styles.footLink} onPress={() => router.push("/legal/terms")} accessibilityRole="link">
          Terms of Use
        </Text>{" "}
        and{" "}
        <Text style={styles.footLink} onPress={() => router.push("/legal/privacy")} accessibilityRole="link">
          Privacy Policy
        </Text>
        .
      </Text>
      {/* The three house rules, beneath what applying agrees to (they are part of the Terms). */}
      <HouseRules />
    </GateLayout>
  );
}

const styles = StyleSheet.create({
  portrait: { alignItems: "center", marginBottom: spacing.xl },
  portraitImage: { width: 82, height: 82, borderRadius: 41 },
  portraitEmpty: {
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  portraitLabel: {
    fontFamily: type.mono,
    fontSize: 9,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: colors.inkFaint,
    marginTop: spacing.sm + 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginBottom: spacing.xl,
  },
  footLink: { textDecorationLine: "underline", color: colors.ink },
  footnote: {
    fontFamily: type.serif,
    fontSize: 12,
    lineHeight: 19,
    color: colors.inkSoft,
    textAlign: "center",
    marginTop: spacing.lg,
  },
});
