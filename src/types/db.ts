/**
 * Database types for the VINTAGE Supabase schema.
 *
 * Hand-maintained to mirror supabase/migrations. Once you have a running
 * Supabase project you can regenerate this file with:
 *
 *   npx supabase gen types typescript --local > src/types/db.generated.ts
 *
 * and swap the import. The shapes below intentionally match what the
 * generator emits so the swap is mechanical.
 */

export type MembershipStatus =
  | "applied"
  | "waitlisted"
  | "approved"
  | "rejected"
  | "suspended";

export type ApplicationStatus = "pending" | "approved" | "waitlisted" | "rejected";

export type MediaType = "photo" | "video";

export type ActivityType =
  | "like"
  | "comment"
  | "follow"
  | "follow_request"
  | "moderation"
  | "message"
  | "tag";

/** A follow of a private member waits for that member to accept it. */
export type FollowStatus = "pending" | "accepted";

/** A report names a post, a comment or a profile; or, filed from the website's removal form (0046), a removal request. */
export type ReportTargetType = "post" | "comment" | "profile" | "removal";

export type ReportStatus = "open" | "resolved" | "dismissed";

export type ModerationActionType =
  | "warning"
  | "suspension"
  | "reinstatement"
  | "post_removal"
  | "comment_removal";

export type ProfileRow = {
  id: string;
  username: string;
  full_name: string | null;
  bio: string;
  avatar_url: string | null;
  city: string | null;
  social_handle: string | null;
  role: "member" | "admin";
  status: MembershipStatus;
  invite_quota: number;
  /**
   * Permanent membership number, counting from 1, assigned by the database
   * when the member is let in. Null until then. Never edited by a member.
   */
  member_no: number | null;
  /**
   * Whether the member shows that number on their profile and their
   * prints (Settings, "Show my member number"; 0041). Off unless they turn
   * it on. Absent from a profile read from a database before 0041, which
   * reads as off: only `true` shows it (src/utils/membership.ts).
   */
  show_member_no?: boolean | null;
  /** The member who nominated them, recorded at the moment of joining. */
  invited_by: string | null;
  /** Private members approve each follower by hand. */
  is_private: boolean;
  /**
   * One of the club's own house accounts (0011), never a member's. Read
   * only where a list must leave them out (the admins' Known to,
   * fetchKnownMembers); absent from rows read without it.
   */
  is_house?: boolean;
  post_count: number;
  follower_count: number;
  following_count: number;
  created_at: string;
  approved_at: string | null;
}

export type ApplicationRow = {
  id: string;
  user_id: string;
  full_name: string;
  desired_username: string;
  avatar_url: string | null;
  social_handle: string | null;
  city: string | null;
  inviter: string | null;
  reason: string;
  status: ApplicationStatus;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

export type InviteRow = {
  id: string;
  code: string;
  created_by: string;
  used_by: string | null;
  created_at: string;
  used_at: string | null;
}

export type FollowRow = {
  follower_id: string;
  followee_id: string;
  status: FollowStatus;
  created_at: string;
}

export type PostRow = {
  id: string;
  author_id: string;
  media_type: MediaType;
  media_path: string;
  thumb_path: string | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  filter_id: string;
  /**
   * Whether the filter is already in the file's pixels. Always true for a
   * photograph published through the app; true for a video only where the
   * phone could bake it. False means the filter is applied at play time.
   */
  filter_baked: boolean;
  show_date_stamp: boolean;
  caption: string;
  /** Capture date from the source file's EXIF; null when it carried none. */
  taken_at: string | null;
  /** The name of the place the author typed or chose, not a coordinate. */
  location: string | null;
  /**
   * The chosen place's own point on the map (typed and looked up, or picked
   * from the places suggested near the photograph or the phone); never the
   * camera's or the phone's raw GPS. Null when only words were kept, or the
   * place could not be found.
   */
  lat: number | null;
  lng: number | null;
  /** The provider's identifier for that place, when one was chosen rather than typed. */
  place_id: string | null;
  like_count: number;
  comment_count: number;
  created_at: string;
  removed_at: string | null;
  removed_by: string | null;
}

/** The tagged member's status. A tag shows on their profile only once accepted. */
export type TagStatus = "pending" | "accepted" | "declined";

export type PostTagRow = {
  post_id: string;
  user_id: string;
  tagged_by: string;
  status: TagStatus;
  created_at: string;
  decided_at: string | null;
}

/** A number an admin may turn: `default_invite_quota`, for now. */
export type AppSettingRow = {
  key: string;
  value: unknown;
  updated_at: string;
  updated_by: string | null;
}

/** Where a member's phone can be reached. One row per device token. */
export type PushTokenRow = {
  token: string;
  user_id: string;
  platform: "ios" | "android" | "web";
  device: string | null;
  created_at: string;
  updated_at: string;
  invalid_at: string | null;
}

/** What a member wants to be told about. Absent row means all of it. */
export type NotificationPrefsRow = {
  user_id: string;
  likes: boolean;
  comments: boolean;
  follows: boolean;
  tags: boolean;
  messages: boolean;
  posts: boolean;
  memories: boolean;
  updated_at: string;
}

/** One member keeping another out of their view. Owned by the blocker. */
export type BlockRow = {
  blocker_id: string;
  blocked_id: string;
  created_at: string;
}

/** A member's own names for their eras, and the photographs they moved between them (0022). One row per member. */
export type EraEditRow = {
  author_id: string;
  /** An era's automatic title to the member's name for it. */
  titles: Record<string, string>;
  /** A photograph's id to the automatic title of the era it was moved into. */
  moves: Record<string, string>;
  /** The time zone those titles were read in, the member's when they first arranged their eras; null reads them on each phone's own. */
  time_zone: string | null;
  updated_at: string;
}

/** A photograph the author chose to show beyond the club, keyed by an unguessable token. */
export type PostShareRow = {
  token: string;
  post_id: string;
  owner_id: string;
  format: "print" | "story";
  theme: "paper" | "darkroom";
  created_at: string;
  revoked_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
}

/** One step of the sharing loop, counted. */
export type ShareEventRow = {
  id: string;
  kind: "share_started" | "link_created" | "page_opened" | "membership_requested";
  actor_id: string | null;
  post_id: string | null;
  token: string | null;
  format: "print" | "story" | null;
  theme: "paper" | "darkroom" | null;
  created_at: string;
}

export type LikeRow = {
  post_id: string;
  user_id: string;
  created_at: string;
}

export type CommentRow = {
  id: string;
  post_id: string;
  author_id: string;
  body: string;
  created_at: string;
  removed_at: string | null;
  removed_by: string | null;
}

export type ActivityRow = {
  id: string;
  recipient_id: string;
  actor_id: string | null;
  type: ActivityType;
  post_id: string | null;
  comment_id: string | null;
  message: string | null;
  created_at: string;
  read_at: string | null;
}

export type ReportRow = {
  id: string;
  /** Null once the member who filed it has deleted their account (0031): the report stays. */
  reporter_id: string | null;
  target_type: ReportTargetType;
  post_id: string | null;
  comment_id: string | null;
  profile_id: string | null;
  reason: string;
  details: string | null;
  status: ReportStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  /** When what it names must be gone by (0046): set for an intimate image, 48 hours after the report or request was received. */
  remove_by?: string | null;
  /** When the admins were last reminded of it (0046). */
  reminded_at?: string | null;
  /** The removal request it was filed for, when it came from the website's form (0046). */
  removal_request_id?: string | null;
}

/** What a removal request asks to have taken down (0046). */
export type RemovalKind = "intimate" | "copyright" | "other";

/** A request filed from the website's removal form (0046). Read by admins only. */
export type RemovalRequestRow = {
  id: string;
  reference: string;
  kind: RemovalKind;
  received_at: string;
  remove_by: string | null;
  email: string;
  name: string;
  acting_for: "self" | "authorized";
  relationship: string | null;
  locations: string;
  description: string;
  work: string | null;
  suspect: boolean;
};

export type ModerationActionRow = {
  id: string;
  admin_id: string;
  target_profile_id: string;
  action: ModerationActionType;
  post_id: string | null;
  comment_id: string | null;
  note: string;
  created_at: string;
}

/** A one-to-one thread. The pair is stored in a fixed order, so two people
 *  can only ever have a single conversation between them. */
export type ConversationRow = {
  id: string;
  user_a: string;
  user_b: string;
  created_at: string;
  last_message_at: string;
}

/** Words, a shared photograph, or both — never neither. */
export type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  post_id: string | null;
  created_at: string;
  read_at: string | null;
}

type Table<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<ProfileRow>;
      applications: Table<ApplicationRow>;
      invites: Table<InviteRow>;
      follows: Table<FollowRow>;
      posts: Table<PostRow>;
      post_tags: Table<PostTagRow>;
      app_settings: Table<AppSettingRow>;
      push_tokens: Table<PushTokenRow>;
      notification_prefs: Table<NotificationPrefsRow>;
      blocks: Table<BlockRow>;
      post_shares: Table<PostShareRow>;
      era_edits: Table<EraEditRow>;
      share_events: Table<ShareEventRow>;
      likes: Table<LikeRow>;
      comments: Table<CommentRow>;
      activity: Table<ActivityRow>;
      reports: Table<ReportRow>;
      moderation_actions: Table<ModerationActionRow>;
      conversations: Table<ConversationRow>;
      messages: Table<MessageRow>;
      removal_requests: Table<RemovalRequestRow>;
    };
    Views: Record<string, never>;
    Functions: {
      // Legacy, from the one-shot code era. Left declared because the
      // functions still exist in the database; nothing calls them.
      redeem_invite: {
        Args: { p_code: string };
        Returns: boolean;
      };
      create_invite: {
        Args: Record<string, never>;
        Returns: string;
      };
      join_with_invite: {
        Args: { p_slug: string };
        Returns: boolean;
      };
      /** The home feed, a page at a time after the post given, as the caller (migration 0025). */
      feed_page: {
        Args: { p_limit?: number; p_before_at?: string | null; p_before_id?: string | null };
        Returns: PostRow[];
      };
      /** The posts of the caller's feed that went up on today's date in an earlier year, in their zone (migration 0059). */
      feed_memories: {
        Args: { p_tz: string };
        Returns: PostRow[];
      };
      /** Older builds' path (1.1 and 1.2), and 1.3's when 0053 is missing: 0053 maps the new answers to the five they know. */
      redeem_invite_link: {
        Args: { p_slug: string };
        Returns: string;
      };
      default_invite_quota: {
        Args: Record<string, never>;
        Returns: number;
      };
      admin_set_default_invite_quota: {
        Args: { p_quota: number };
        Returns: number;
      };
      admin_set_invite_quota: {
        Args: { p_profile_id: string; p_quota: number };
        Returns: number;
      };
      create_post_share: {
        Args: { p_post_id: string; p_format: string; p_theme: string };
        Returns: string;
      };
      revoke_post_share: {
        Args: { p_post_id: string };
        Returns: undefined;
      };
      shared_post: {
        Args: { p_token: string };
        Returns: {
          media_type: string;
          has_poster: boolean;
          width: number | null;
          height: number | null;
          location: string | null;
          taken_at: string | null;
          created_at: string;
          username: string;
        }[];
      };
      /** For the page's own server only: the file behind a live share, to a caller holding the server key. */
      shared_post_media: {
        Args: { p_token: string; p_key: string };
        Returns: { media_path: string; thumb_path: string | null; media_type: string }[];
      };
      record_share_event: {
        Args: { p_token: string; p_kind: string };
        Returns: undefined;
      };
      block_member: {
        Args: { p_user: string };
        Returns: undefined;
      };
      unblock_member: {
        Args: { p_user: string };
        Returns: undefined;
      };
      delete_my_account: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      invite_link_owner: {
        Args: { p_slug: string };
        Returns: { inviter: string | null; open: boolean }[];
      };
      ensure_invite_link: {
        Args: Record<string, never>;
        Returns: { slug: string; allowance: number; used: number }[];
      };
      set_invite_slug: {
        Args: { p_slug: string };
        Returns: string;
      };
      rotate_invite_link: {
        Args: Record<string, never>;
        Returns: string;
      };
      decide_application: {
        Args: { p_application_id: string; p_decision: ApplicationStatus };
        Returns: undefined;
      };
      admin_warn_member: {
        Args: { p_profile_id: string; p_note: string };
        Returns: undefined;
      };
      admin_set_suspension: {
        Args: { p_profile_id: string; p_suspended: boolean; p_note: string };
        Returns: undefined;
      };
      admin_remove_post: {
        Args: { p_post_id: string; p_note: string };
        Returns: undefined;
      };
      admin_remove_comment: {
        Args: { p_comment_id: string; p_note: string };
        Returns: undefined;
      };
      resolve_report: {
        Args: { p_report_id: string; p_status: ReportStatus; p_note: string };
        Returns: undefined;
      };
      username_available: {
        Args: { p_username: string };
        Returns: boolean;
      };
      /** 0036: files this phone's push token under the caller, from whoever held it. */
      claim_push_token: {
        Args: { p_token: string; p_platform: "ios" | "android" | "web"; p_device: string | null };
        Returns: undefined;
      };
      /** 0037: the caller's threads with unread messages from the other member, and how many. */
      unread_message_counts: {
        Args: Record<string, never>;
        Returns: { conversation_id: string; unread: number }[];
      };
      /** 0048: the caller says they are 18 or over, and where they said it. */
      attest_adult: {
        Args: { p_via: "apply" | "invite" | "waiting_room" };
        Returns: undefined;
      };
      /** 0049: the caller opened the app today (one row a member a UTC day). */
      note_presence: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      /** 0049: the club's growth, for admins only (src/api/growth.ts). */
      admin_growth: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      /** 0050: the admins' Launch screen (src/api/launch.ts). */
      admin_launch: { Args: Record<string, never>; Returns: unknown };
      admin_set_circle: { Args: { p_circle: number | null; p_name: string; p_target: number }; Returns: number };
      admin_mark_circle: { Args: { p_circle: number; p_usernames: string[] }; Returns: unknown };
      admin_unmark_circle: { Args: { p_profile_id: string }; Returns: undefined };
      /** 0051: an admin deletes an account (suspended now; push version 6 removes its files, then the account). */
      admin_delete_account: { Args: { p_profile_id: string; p_reason: string }; Returns: undefined };
      /** 0051: the push function's alone (the service role): the account deleted once its files are gone. */
      finish_account_deletion: { Args: { p_profile_id: string }; Returns: string };
      /** 0053: an invitation for one person, made by the member signed in: its id, its code and when it lapses. */
      create_invitation: { Args: Record<string, never>; Returns: { id: string; code: string; expires_at: string }[] };
      /** 0053: the member's unused invitations, whether another can be made, and their old shared link (src/api/invitations.ts). */
      my_invitations: { Args: Record<string, never>; Returns: unknown };
      /** 0056: what Settings shows of the member's own username; null for no profile. */
      my_username: { Args: Record<string, never>; Returns: unknown };
      /** 0056: the one way a member changes their username; the server's own words when it refuses. */
      change_username: { Args: { p_username: string }; Returns: unknown };
      /** 0056: the name a member has now, asked by one they left while it is held (any, for an admin). */
      username_now: { Args: { p_username: string }; Returns: string | null };
      /** 0057: the member's own live key (MyKey, src/types/keys.ts), or null; never its door code. */
      my_key: { Args: Record<string, never>; Returns: unknown };
      /** 0057: the member's own key reported lost; its Nº. */
      report_my_key_lost: { Args: Record<string, never>; Returns: number };
      /** 0057: Admin → Keys (src/api/keys.ts), for admins only. */
      admin_list_keys: { Args: Record<string, never>; Returns: unknown };
      admin_issue_key: { Args: { p_key_no: number; p_member: string }; Returns: unknown };
      admin_set_key_status: { Args: { p_key_no: number; p_status: string }; Returns: unknown };
      /** 0057: Reception's evenings and admissions, for admins only. */
      admin_create_event: { Args: { p_name: string; p_held_on: string }; Returns: unknown };
      admin_list_events: { Args: Record<string, never>; Returns: unknown };
      reception_admit: { Args: { p_event: string; p_code: string }; Returns: unknown };
      reception_admit_member: { Args: { p_event: string; p_member: string }; Returns: unknown };
      /** 0053: cancel one of the member's own unused invitations; true when it was. */
      cancel_invitation: { Args: { p_id: string }; Returns: boolean };
      /** 0053: take up an invitation (a one-person code, or an old shared link's ending), with every answer. */
      redeem_invitation: { Args: { p_code: string }; Returns: string };
      /** 0053: close the member's old shared link. */
      close_shared_link: { Args: Record<string, never>; Returns: undefined };
      /** 0052: the push function's alone (the service role): of a photograph's followers, those to tell now. */
      post_notice_claim: { Args: { p_post: string; p_followers: string[] }; Returns: string[] };
      /** 0052: the push function's alone (the service role): the combined notices of new photographs now due. */
      post_notice_digest: {
        Args: { p_limit: number };
        Returns: { follower_id: string; names: string[]; authors: number; photographs: number; films: number }[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

/** A post joined with its author profile, as fetched for feeds and grids. */
export type PostWithAuthor = PostRow & {
  author: Pick<ProfileRow, "id" | "username" | "full_name" | "avatar_url">;
};

/** A tag joined with the member it names. */
export type PostTagWithMember = PostTagRow & {
  member: Pick<ProfileRow, "id" | "username" | "full_name" | "avatar_url">;
};

/** A comment joined with its author profile. */
export type CommentWithAuthor = CommentRow & {
  author: Pick<ProfileRow, "id" | "username" | "avatar_url">;
};

/** An inbox row: the thread, the other member, and its latest message. */
export type ConversationWithPeer = ConversationRow & {
  peer: Pick<ProfileRow, "id" | "username" | "full_name" | "avatar_url">;
  last_message: MessageRow | null;
  unread_count: number;
};

/**
 * A message joined with the photograph it shares, when it shares one:
 * null when there is none to show, undefined while it could not be read.
 */
export type MessageWithPost = MessageRow & {
  post: PostWithAuthor | null | undefined;
};

/** An activity item joined with actor and post preview. */
export type ActivityWithRefs = ActivityRow & {
  actor: Pick<ProfileRow, "id" | "username" | "avatar_url"> | null;
  post: Pick<PostRow, "id" | "media_path" | "thumb_path" | "media_type"> | null;
  /**
   * A comment's words, which its row quotes (src/utils/commentNotice.ts).
   * Null for every other notice, and for a comment an admin has removed,
   * whoever reads it, admins too (fetchActivity asks only for a live
   * comment's words, src/api/activity.ts).
   */
  comment: Pick<CommentRow, "body"> | null;
};
