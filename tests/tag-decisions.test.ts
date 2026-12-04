import { describe, expect, it } from "vitest";
import { code } from "./helpers/screenSource";

/**
 * A tag on you, decided and shown, read from the source: what Activity
 * says when a decision does not go through.
 */

describe("deciding a tag on Activity", () => {
  const activity = code("app/(tabs)/activity.tsx");
  const decide = activity.slice(activity.indexOf("const decide = useMutation({"), activity.indexOf("const openMember = useOpenProfile();"));

  it("says so when Show on my profile or Not this one does not go through, as the other decision screens do", () => {
    expect(decide).toMatch(/mutationFn: \(\{ postId, status \}[^)]*\) =>\s*decideTag\(userId, postId, status\),/);
    expect(decide).toMatch(/onError: \(err\) => showAlert\("That didn’t work", errorMessage\(err, "Nothing changed\. Try again in a moment\."\)\),/);
    expect(code("app/requests.tsx")).toContain('showAlert("That didn’t work", errorMessage(err, "Nothing changed. Try again in a moment."));');
    expect(activity).toMatch(/import \{ showAlert \} from "@\/utils\/alert";/);
    expect(activity).toMatch(/import \{ errorMessage \} from "@\/utils\/errorMessage";/);
  });
});
