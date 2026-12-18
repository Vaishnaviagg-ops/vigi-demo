# Vigi — local preview

Vigi is a private, installable web-app prototype. It runs in your browser and needs no paid packages or API keys.

## Public family demo

The demo is published at https://vaishnaviagg-ops.github.io/vigi-demo/. The website source is public. Personal Vigi data is stored in each visitor's own browser and is not sent to this website.

## Open on your computer

1. Install Python 3 if it is not already available.
2. From this folder, run `python3 -m http.server 8000 --bind 127.0.0.1`.
3. Open `http://localhost:8000` in a recent browser. Keep the terminal window open while you use it.
4. Use the browser’s **Install app** option to open Vigi in its own app window.

On Windows, run `py -m http.server 8000 --bind 127.0.0.1` instead.

## Install on a phone

The local preview on your computer is not accessible to a phone automatically. To install on Android or iPhone, the app must first be hosted at an HTTPS address. On Android, choose **Install app** or **Add to Home screen** in the browser. On iPhone, open the HTTPS address in Safari and choose **Share → Add to Home Screen**. Hosting, accounts shared between devices, and cloud backup are not configured in this prototype.

## Privacy and prototype limits

- Diary entries, small documents, drafts, and saved prompts are encrypted with AES-GCM in browser storage, using a key derived from your password with PBKDF2. Your recovery key can restore access and should be kept private and offline.
- The data exists only in this browser profile. Clearing browser data or losing both the password and recovery key can make it unrecoverable. Export encrypted backups and keep a separate copy; do not rely on this preview as the only copy of important documents.
- Vigi’s assistant can run a small WebLLM model directly in the browser through WebGPU. It has no paid API key and the model download happens only when the first AI chat is used. If WebGPU or the model CDN is unavailable, Vigi provides a clearly labelled starter reply instead.
- Social posts, reels, stories, likes, comments, shares and reports work locally in the browser. No Instagram, Facebook or YouTube account is connected. Cross-device social sharing and account moderation require a secure backend.
- The preview intentionally does not store third-party passwords or support private chats, multi-device accounts, payment plans, or cloud recovery.
