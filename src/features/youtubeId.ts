export const YT_ID = /^[\w-]{11}$/;

export const isYouTubeId = (v: unknown): v is string => typeof v === 'string' && YT_ID.test(v);

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

/** Accepts a bare id, watch?v=, youtu.be/, embed/, live/ and shorts/ forms. */
export function extractYouTubeId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (YT_ID.test(trimmed)) return trimmed;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  let id: string | null | undefined = null;
  if (host === 'youtu.be' || host === 'www.youtu.be') id = url.pathname.split('/')[1];
  else if (HOSTS.has(host)) {
    const m = url.pathname.match(/^\/(?:embed|live|shorts)\/([^/]+)/);
    id = m ? m[1] : url.searchParams.get('v');
  }
  return isYouTubeId(id) ? id : null;
}
