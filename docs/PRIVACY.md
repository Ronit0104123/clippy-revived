# Privacy policy: Clippy, Revived

Last updated: 6 December 2026

Clippy, Revived is a Chrome extension that notices when you are stuck on a LeetCode problem or a
YouTube video and offers a hint. This page explains what it reads, what it sends and where.

## What stays on your device

Clippy watches how you work on the page: failed runs, undo bursts, time spent, and rewinds in a
video. It uses these only to decide when to offer help. They are never sent anywhere.

Your settings, such as on/off, snooze, the sites you allowed and your time per problem, are kept
in Chrome's local storage on your device.

Mistake notes: when Clippy gives you a hint on a LeetCode problem, it keeps a note of it (the
problem, the hint, the line it pointed at and the failing test) in Chrome's local storage. If you
pick a folder on the notes page, Clippy also writes the notes there as Markdown files. Chrome lets
it write to that one folder only. Notes are never sent anywhere. You can turn notes off, or delete
them, at any time.

## What is sent, and when

Nothing is sent from a site until you turn hints on for that site. Clippy then shows you exactly
what it would send. After that, something is sent only when you ask for a hint or send a chat
message. Each request carries:

- the visible text of the problem or video page (for a video: its title, description and the
  captions around the part you keep rewinding);
- on LeetCode: your code, your latest run result, the problem's difficulty, the minutes spent and
  the number of failed runs;
- your chat messages, if you use the chat.

Before sending, Clippy removes things that look like email addresses, phone numbers, card numbers,
ID numbers, and API keys or other secrets.

## Where it goes

Requests go to the Clippy server, which runs on Cloudflare Workers. The server passes them to an
AI provider (Google Gemini, or OpenAI) to write the hint, and sends the hint back.

The Clippy server does not store your page text, code or messages. Its logs record only the time,
the status, how long the request took and the type of page. To limit use per day, it keeps a
salted hash of your network address, never the address itself, and deletes it every day.

The AI providers handle the data under their own API terms:
[Google Gemini API terms](https://ai.google.dev/gemini-api/terms) and
[OpenAI's data controls](https://platform.openai.com/docs/guides/your-data).

## What we don't do

- We don't sell or share your data with anyone else.
- We don't use it for advertising, or for anything other than writing your hint.
- We don't create accounts, and we don't collect your name or email.
- We don't run in incognito windows.

## Your choices

You can turn Clippy off, snooze it, or block it on a site from its popup. Removing the extension
deletes everything it stored on your device.

## Contact

Questions: open an issue at
[github.com/Ronit0104123/clippy-revived](https://github.com/Ronit0104123/clippy-revived/issues).
