# VIGI — combined update package

This package contains the current VIGI project plus the requested UI updates. Upload the contents of this folder to the root of the existing `vigi-demo` GitHub repository (after backing up the current repo).

## Included in this update
- The exact supplied silver VIGI logo is used in the app header and sign-in screens; a square icon is included for the installed app.
- Black/gold dark theme and readable light theme are retained.
- VIGI AI is removed from the main navigation and opened from the floating AI button. The chat panel has a fixed height and scrolls internally. Daily AI message limit is disabled in the frontend. The Edge Function system prompt identifies the assistant as VIGI AI.
- Home profile shortcut and local profile photo, username, display name and bio editing. Notification mute preference is available in settings.
- “Settings & Safety” combines the settings and Safe & Sound content in one navigation section.
- Home image stories have a pre-save editor for text, colour and size. Saved stories remain local to this browser.
- Social Hub has Reels, Create Post, Chats and Archive. Instagram, Facebook and YouTube connection setup placeholders are shown.
- Search has a VIGI username search screen.
- Business Hub includes local draft record creation for quotations, sales, items, parties and receipts, with WhatsApp share links, plus a My Diary shortcut.
- Mobile navigation and responsive chat layout are updated.

## Important limitations — read before publishing
This is still a local-first static app. Some requested features cannot become real multi-user services from frontend code alone:
- **VIGI AI:** the app calls the Supabase Edge Function at `/functions/v1/vigi-ai`. The function must be deployed to the existing Supabase project and the server secret `AI_API_KEY` must be set. If the key is missing, AI will return an error. The model provider may be Gemini, but the assistant identity/prompt is VIGI AI. Never put the provider key in `supabase-config.js`.
- **Search users:** requires a shared VIGI account directory and secure cloud authentication; this package displays the search UI but cannot discover other users yet.
- **Instagram/Facebook/YouTube:** Connect buttons explain the setup requirement. Actual OAuth publishing requires developer apps, approved API permissions, redirect URLs and backend token handling.
- **Business Hub:** records are saved locally and can be shared as WhatsApp text. These are not GST-compliant invoice PDFs or cloud-synced business records yet. Connecting external billing software requires its API/OAuth documentation.
- **Profile/password:** profile photo, username and bio are local. Forgot password uses the existing recovery-key flow. A normal in-session password change is not provided because this app encrypts local data with the original password-derived key.
- **Stories/posts/diary/files:** remain local to this device. They are not public to other VIGI users and do not sync across devices.
- **Notifications:** the mute preference is local; realtime cloud notifications require backend integration.

## Deploy steps
1. Back up the existing GitHub repository.
2. Upload all files and folders from this package to the repository root, replacing the matching files, and commit the changes.
3. In Supabase Dashboard → Edge Functions → `vigi-ai`, deploy `supabase/functions/vigi-ai/index.ts`.
4. In Supabase Edge Function Secrets, set `AI_API_KEY` to your provider key. Optionally set `AI_BASE_URL` and `AI_MODEL` to the provider's currently supported OpenAI-compatible endpoint/model.
5. Open the GitHub Pages site and hard-refresh (Ctrl+Shift+R). If the browser still shows the old app, clear the site cache/service worker and reload.

Do not run `supabase-schema.sql` blindly. Cloud tables and policies need review and testing before enabling shared accounts, posts, media, notifications or messages.


## Logo/cache refresh
- The supplied silver VIGI logo is used for the app wordmark and the matching V mark is used for the installed app icon.
- The service-worker cache version has been bumped. After publishing, if an old icon remains, close all VIGI tabs/app windows and reopen the site; on mobile, remove the old home-screen shortcut and install it again if the launcher keeps its cached icon.
