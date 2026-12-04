// Tipos compartidos de Social Hub. Todo el contenido pertenece a UNA marca:
// el compositor, la cola y el repurposing siempre operan dentro de la marca
// elegida para que nunca se cruce contenido entre marcas.

export type Platform =
  | "instagram"
  | "facebook"
  | "tiktok"
  | "youtube"
  | "x"
  | "linkedin";

export const PLATFORMS: { id: Platform; label: string }[] = [
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "tiktok", label: "TikTok" },
  { id: "youtube", label: "YouTube" },
  { id: "x", label: "X" },
  { id: "linkedin", label: "LinkedIn" },
];

export interface Brand {
  id: string;
  name: string;
  slug: string;
  color: string;
  description: string;
  created_at: string;
}

export type AccountStatus = "connected" | "expired" | "disconnected" | "error";

export interface SocialAccount {
  id: string;
  brand_id: string;
  platform: Platform;
  display_name: string;
  handle: string;
  external_id: string;
  status: AccountStatus;
  scopes: string[];
  connected_at: string | null;
  token_expires_at: string | null;
}

export type PostKind = "post" | "carousel" | "story" | "short" | "video";

export type PostStatus =
  | "draft"
  | "scheduled"
  | "publishing"
  | "published"
  | "failed";

export interface Post {
  id: string;
  brand_id: string;
  account_ids: string[];
  kind: PostKind;
  text: string;
  media_ids: string[];
  status: PostStatus;
  scheduled_at: string | null;
  published_at: string | null;
  /** Nada se publica sin aprobación explícita de una persona (owner o aprobador). */
  approved: boolean;
  approved_at: string | null;
  /**
   * Quién aprobó: users.id de un owner/aprobador con acceso a la marca, o el
   * valor viejo "owner" (dueño de respaldo). Ver lib/users.ts approverCanPublish.
   */
  approved_by: string | null;
  external_ids: Record<string, string>;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface MediaItem {
  id: string;
  brand_id: string;
  url: string;
  type: "image" | "video";
  width: number | null;
  height: number | null;
  created_at: string;
}

export interface InboxMessage {
  id: string;
  thread_id: string;
  from: string;
  body: string;
  created_at: string;
  incoming: boolean;
}

export interface InboxThread {
  id: string;
  account_id: string;
  platform: Platform;
  contact_name: string;
  contact_handle: string;
  last_message: string;
  unread: boolean;
  needs_follow_up: boolean;
  /** Borrador de respuesta (lo dejan los agentes; Gonzalo lo revisa y envía). */
  draft_reply?: string | null;
  updated_at: string;
  messages?: InboxMessage[];
}

export interface MetricSnapshot {
  id: string;
  brand_id: string;
  platform: Platform | "google_ads" | "google_analytics";
  date: string;
  followers: number | null;
  reach: number | null;
  impressions: number | null;
  clicks: number | null;
  spend_mxn: number | null;
  source: string;
}

export interface LearningNote {
  id: string;
  brand_id: string;
  title: string;
  body: string;
  evidence: string;
  created_at: string;
}

export interface YouTubeAnalysis {
  id: string;
  video_id: string;
  title: string;
  channel: string;
  channel_id: string | null;
  views: number;
  likes: number;
  comments: number;
  duration_seconds: number;
  published_at: string | null;
  engagement_rate: number;
  retention_proxy: string;
  thumbnail_notes: string;
  title_patterns: string;
  transcript_summary: string | null;
  script_adapted: string | null;
  annotations: string;
  brand_id: string | null;
  created_at: string;
}

export interface RepurposeJob {
  id: string;
  brand_id: string;
  source_kind: "video" | "post";
  source_ref: string;
  outputs: { kind: PostKind; title: string; notes: string }[];
  status: "draft" | "ready" | "done";
  created_at: string;
}

export interface ApiError {
  error: string;
  details?: string;
}
