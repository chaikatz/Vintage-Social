import React, { useState } from "react";
import { useRouter } from "expo-router";
import { GateLayout, GateHeading } from "@/components/gate/GateLayout";
import { GateField } from "@/components/gate/GateField";
import { GateButton } from "@/components/gate/GateButton";
import { sendPasswordReset } from "@/api/password";
import { validateEmail } from "@/utils/validation";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";

// A page at the door that breaks breaks only itself, not the whole app.
// There is no header and no tab bar here, so the way back is on the page
// (src/navigation/Recover.tsx): to the page before, or to Home, whose
// guard sends anyone not yet let in to the door or the waiting room.
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * A forgotten password (1.3), from Sign in: the email the account was made
 * with, and a link sent to it (src/api/password.ts). Supabase answers the
 * same whether or not an account uses the address, and so does the page.
 */
export default function ForgotPassword() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    const wrong = email.trim() ? validateEmail(email) : "Enter your email.";
    setError(wrong);
    if (wrong) return;
    setBusy(true);
    try {
      await sendPasswordReset(email);
      setSent(true);
    } catch (err) {
      showAlert(
        "Couldn’t send the link",
        errorMessage(err, "The email couldn’t be sent just now. Try again in a minute, or write to support@vintagesocial.app."),
      );
    } finally {
      setBusy(false);
    }
  };

  const backToSignIn = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(gate)/sign-in");
  };

  return (
    <GateLayout>
      <GateHeading
        eyebrow="Members"
        title="A new password"
        blurb={
          sent
            ? "If an account uses that email, a link to choose a new password is on its way. It works once, within the hour."
            : "Enter the email you joined with. We’ll send a link to choose a new password."
        }
      />

      {sent ? (
        <GateButton title="Back to sign in" variant="outline" onPress={backToSignIn} />
      ) : (
        <>
          <GateField
            label="Email"
            value={email}
            onChangeText={setEmail}
            error={error}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="username"
          />
          <GateButton title="Send the link" variant="solid" onPress={submit} loading={busy} />
        </>
      )}
    </GateLayout>
  );
}
