import type { Caption, VideoInfo } from '../core/extract';
import type { Signal } from '../core/signals';

// YouTube: remembers which part of the video is being re-watched and keeps the
// on-screen captions (when CC is on) in memory, so a hint can be about that part.
// Nothing here is stored or sent; the hint flow reads it only after the user says yes.

const MAX_CAPTIONS = 400;
const MAX_REWINDS = 50;
const CLUSTER_S = 30;
const MAX_SEGMENT_S = 120;

const text = (sel: string) => document.querySelector(sel)?.textContent?.trim() ?? '';

function mainVideo(): HTMLVideoElement | null {
  return (
    [...document.querySelectorAll('video')].sort((a, b) => b.offsetWidth - a.offsetWidth)[0] ?? null
  );
}

export function createVideoTracker() {
  const captions: Caption[] = [];
  const rewinds: Array<{ start: number; end: number }> = [];
  let lastCaption = '';

  function cluster() {
    const last = rewinds[rewinds.length - 1];
    if (!last) return [];
    return rewinds.filter((r) => Math.abs(r.start - last.start) <= CLUSTER_S);
  }

  return {
    onSignal(s: Signal) {
      if (s.kind !== 'rewind') return;
      rewinds.push({ start: s.segmentStart, end: s.segmentEnd });
      if (rewinds.length > MAX_REWINDS) rewinds.shift();
    },

    tick() {
      const v = mainVideo();
      const line = [...document.querySelectorAll('.ytp-caption-segment')]
        .map((e) => e.textContent?.trim() ?? '')
        .filter(Boolean)
        .join(' ');
      if (v && line && line !== lastCaption) {
        captions.push({ t: v.currentTime, text: line });
        if (captions.length > MAX_CAPTIONS) captions.shift();
        lastCaption = line;
      }
    },

    rewindCount: () => cluster().length,

    segment(): VideoInfo['segment'] {
      const c = cluster();
      if (!c.length) return null;
      const start = Math.min(...c.map((r) => r.start));
      const end = Math.min(Math.max(...c.map((r) => r.end)), start + MAX_SEGMENT_S);
      return { start, end: Math.max(end, start + 5) };
    },

    info(): VideoInfo {
      return {
        title: text('h1.ytd-watch-metadata') || document.title.replace(/ - YouTube$/, ''),
        channel: text('ytd-watch-metadata ytd-channel-name a') || text('#owner #channel-name'),
        description: text('#description-inline-expander') || text('#description'),
        segment: this.segment(),
        captions: [...captions],
      };
    },

    /** Caption lines seen so far (for tests / overlay). */
    captionCount: () => captions.length,
  };
}

export type VideoTracker = ReturnType<typeof createVideoTracker>;
