import type { VercelRequest, VercelResponse } from "@vercel/node";

/**
 * apple-app-site-association — what makes https://<host>/i/<slug> (and,
 * from 1.3, /new-password) open the app directly instead of the browser,
 * and what lets iOS offer the club's saved passwords for this site inside
 * the app.
 *
 * Apple fetches this over HTTPS, follows no redirects, and wants
 * application/json. It needs the ten-character Apple Team ID, which is not
 * a secret but is not in the repository either, so it comes from the
 * environment. Without it this returns 404 on purpose: an incomplete file
 * would be cached by Apple and the association would silently not work.
 *
 * Invitations open the app, and from 1.3 the link in the email that
 * chooses a new password (/new-password, app/(gate)/new-password.tsx).
 * The file is the site's, not a build's: 1.2, which asks for it too, opens
 * that link on its home (its app/+not-found.tsx) with nothing to choose
 * the password on, so a member on 1.2 updates the app, or opens the link
 * in Safari (press and hold it). 1.1 never asked for the file.
 * A shared photograph (/s/*) stays on the web: the app has no screen for
 * it, and /s/<token>/request must reach the website's own redirect to the
 * application form.
 */
export default function handler(_req: VercelRequest, res: VercelResponse) {
  const team = process.env.APPLE_TEAM_ID?.trim();
  const bundle = process.env.APPLE_BUNDLE_ID?.trim() || "com.vintage.social";

  if (!team) {
    res.status(404).json({ error: "APPLE_TEAM_ID is not set" });
    return;
  }

  const app = `${team}.${bundle}`;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.status(200).json({
    applinks: {
      details: [
        {
          appIDs: [app],
          components: [
            { "/": "/i/*", comment: "invitations" },
            { "/": "/new-password", comment: "choosing a new password" },
          ],
        },
      ],
    },
    webcredentials: { apps: [app] },
  });
}
