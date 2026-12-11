/**
 * File contents with media: https links become clickable, and links to
 * pictures, audio or video are shown in place. Text stays text (no HTML).
 */

const URL_RE = /(https:\/\/[^\s<>"']+)/g;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)(\?[^\s]*)?$/i;
const AUDIO = /\.(mp3|ogg|wav|m4a)(\?[^\s]*)?$/i;
const VIDEO = /\.(mp4|webm)(\?[^\s]*)?$/i;

/** Splits text into plain parts and links. Exported for tests. */
export function splitLinks(text: string): { text?: string; url?: string }[] {
  const out: { text?: string; url?: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    // Trailing punctuation belongs to the sentence, not the link.
    const url = m[0].replace(/[.,;:!?)\]]+$/, '');
    const start = m.index!;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ url });
    last = start + url.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function mediaKind(url: string): 'image' | 'audio' | 'video' | null {
  const path = url.split('#')[0]!;
  return IMAGE.test(path) ? 'image' : AUDIO.test(path) ? 'audio' : VIDEO.test(path) ? 'video' : null;
}

export function FileText({ text }: { text: string }) {
  const parts = splitLinks(text);
  const media = parts.filter((p) => p.url && mediaKind(p.url));
  return (
    <div className="file-wrap">
      <pre className="file">
        {parts.map((p, i) =>
          p.url ? (
            <a key={i} href={p.url} target="_blank" rel="noopener noreferrer">
              {p.url}
            </a>
          ) : (
            p.text
          ),
        )}
      </pre>
      {media.map((p, i) => {
        const kind = mediaKind(p.url!);
        return kind === 'image' ? (
          <img key={i} className="file-media" src={p.url} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : kind === 'audio' ? (
          <audio key={i} className="file-media" src={p.url} controls preload="none" />
        ) : (
          <video key={i} className="file-media" src={p.url} controls preload="none" />
        );
      })}
    </div>
  );
}
