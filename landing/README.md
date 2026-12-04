# Landing page

The public page for Clippy, Revived: one static HTML file and one stylesheet, no build step
and no JavaScript.

| File          | What it is                                                                             |
| ------------- | -------------------------------------------------------------------------------------- |
| `index.html`  | The page: hero, product view, who it's for, how it works, features, privacy, questions |
| `styles.css`  | All styles. Colours are the extension's tokens from `extension/src/ui/tokens.ts`       |
| `favicon.svg` | The paperclip mascot from `extension/src/ui/mascot.ts`                                 |

## Preview

```bash
python3 -m http.server 4321 --directory landing
```

Then open http://localhost:4321. The page follows the system light or dark setting.

## Chrome Web Store

Every "Add to Chrome" button carries `data-store` and opens the listing,
https://chromewebstore.google.com/detail/ggcegpejkclcoeaipolhkbfgkocjlkpa, in a new tab. If the listing moves, change those hrefs together.

## Before launch

- **Share image.** There is no `og:image` yet; add a screenshot of the hero as `share.jpg` and
  reference it in the `<head>`.
- **Canonical URL.** Uncomment the `<link rel="canonical">` once the page has a domain.

## Notes

- Fonts are Geist and Geist Mono from Google Fonts; everything else is local.
- The Content-Security-Policy in the `<head>` allows only this folder's files and Google Fonts. Keep
  it that way: the page needs no scripts.
- Motion is CSS only and stops under `prefers-reduced-motion`.
