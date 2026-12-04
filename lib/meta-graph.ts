// Versión de Graph API de Meta en un solo lugar.
// v21.0 se elimina el 21-ene-2027; v27.0 salió el 4-nov-2026
// (developers.facebook.com/blog/post/2026/11/04/introducing-graph-api-v27-and-marketing-api-v27).
// Se puede fijar otra con META_GRAPH_VERSION (por ejemplo "v27.0") sin tocar código.

export function metaGraphVersion(): string {
  const v = process.env.META_GRAPH_VERSION?.trim();
  return v && /^v\d{2}\.0$/.test(v) ? v : "v27.0";
}

export function metaGraphBase(): string {
  return `https://graph.facebook.com/${metaGraphVersion()}`;
}

export function metaOAuthDialog(): string {
  return `https://www.facebook.com/${metaGraphVersion()}/dialog/oauth`;
}
