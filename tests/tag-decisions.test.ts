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

describe("the tags on a photograph's page", () => {
  const page = code("app/post/[id].tsx");

  it("are the accepted ones, and yours while it waits on you, never one you declined", () => {
    // Tags are pending, accepted or declined (0015), and the tagged member
    // reads their own row in every state ("post_tags: members read accepted").
    const sql = code("supabase/migrations/0015_tags_and_places.sql");
    expect(sql).toMatch(/check \(status in \('pending', 'accepted', 'declined'\)\)/);
    expect(sql).toMatch(/and \(status = 'accepted' or user_id = auth\.uid\(\) or tagged_by = auth\.uid\(\)\)/);
    expect(page).toMatch(
      /const shownTags = withMembers\(tagsQ\.data \?\? \[\]\)\.filter\(\s*\(t\) => t\.status === "accepted" \|\| \(t\.user_id === userId && t\.status === "pending"\),\s*\);/,
    );
    // Remove me is offered for a tag still shown: accepted or pending.
    expect(page).toMatch(/const myTag = shownTags\.find\(\(t\) => t\.user_id === userId\);/);
  });
});
