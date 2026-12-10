import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../api/aasa";

/**
 * The apple-app-site-association file. Apple caches what it fetches, so a
 * file missing its team is never served: the route answers 404 until the
 * team is set. Once it is, invitations open the app, and from 1.3 the link
 * that chooses a new password does too, and the site's saved passwords are
 * offered inside it. Shared photographs stay on the web.
 */

function call() {
  let status = 0;
  let json: unknown = undefined;
  const headers: Record<string, string> = {};
  const res = {
    setHeader: (k: string, v: string) => void (headers[k] = v),
    status(s: number) {
      status = s;
      return this;
    },
    json(b: unknown) {
      json = b;
    },
  };
  handler({ headers: {}, query: {} } as never, res as never);
  return { status, json, headers, text: JSON.stringify(json) };
}

beforeEach(() => {
  vi.stubEnv("APPLE_TEAM_ID", "");
  vi.stubEnv("APPLE_BUNDLE_ID", "");
});

afterEach(() => vi.unstubAllEnvs());

describe("the apple-app-site-association file", () => {
  it("answers 404 while the team is not set, so Apple never caches a file that cannot work", () => {
    const { status, text } = call();
    expect(status).toBe(404);
    expect(text).toBe('{"error":"APPLE_TEAM_ID is not set"}');
  });

  it("opens invitations and the new-password link in the app and offers the site's passwords there, and nothing else", () => {
    vi.stubEnv("APPLE_TEAM_ID", "ABCDE12345");
    const { status, text, headers } = call();
    expect(status).toBe(200);
    expect(text).toBe(
      '{"applinks":{"details":[{"appIDs":["ABCDE12345.com.vintage.social"],"components":[{"/":"/i/*","comment":"invitations"},{"/":"/new-password","comment":"choosing a new password"}]}]},"webcredentials":{"apps":["ABCDE12345.com.vintage.social"]}}',
    );
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["Cache-Control"]).toBe("public, max-age=3600");
    // A shared photograph has no screen in the app, and its request link must reach the website.
    expect(text).not.toContain("/s/");
  });

  it("names another bundle when one is set", () => {
    vi.stubEnv("APPLE_TEAM_ID", "ABCDE12345");
    vi.stubEnv("APPLE_BUNDLE_ID", "com.example.other");
    const { text } = call();
    expect(text).toBe(
      '{"applinks":{"details":[{"appIDs":["ABCDE12345.com.example.other"],"components":[{"/":"/i/*","comment":"invitations"},{"/":"/new-password","comment":"choosing a new password"}]}]},"webcredentials":{"apps":["ABCDE12345.com.example.other"]}}',
    );
  });
});
