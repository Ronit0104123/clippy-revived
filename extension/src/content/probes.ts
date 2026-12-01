import type { DomProbes } from '../core/classifier';
import { EDITOR_SELECTOR } from '../core/extract';

export { EDITOR_SELECTOR };

export function probeDom(): DomProbes {
  const videos = [...document.querySelectorAll('video')];
  return {
    hasCodeEditor: document.querySelector(EDITOR_SELECTOR) !== null,
    hasVideo: videos.some((v) => v.offsetWidth >= 200),
    hasArticleBody: document.querySelectorAll('article p, main p').length >= 5,
  };
}
