# VIGI refreshed project — status and setup

## Included in this package
- Refreshed black-and-gold visual theme and follower/community logo mark.
- Home story circles with local image/video story preview.
- Floating VIGI AI shortcut (opens the existing assistant screen; the assistant is still prototype/local, not a connected AI model).
- Notification panel UI (local placeholder until realtime backend is connected).
- Settings for profile display name, local username, language preference, mute preference and logout.
- Business Hub shortcut to the existing private My Diary.
- Six-character minimum for new local passwords and recovery password changes.
- Expanded Supabase SQL schema for profiles, posts, stories, follows, blocks, likes, comments, notifications, business profiles, encrypted diary metadata, preferences, reports and private media storage.

## Important: what is and is not complete
The frontend is still a local-first prototype. Local stories, profile edits, settings, diary and files stay encrypted in this browser. They are not yet shared between users.
The SQL schema is prepared but has NOT been executed in your Supabase project. Creating a Supabase project and copying a publishable key does not create tables or connect the app.
Cloud authentication, shared feed/story queries, realtime notifications, media uploads, moderation/admin workflows and user migration still require integration and testing after the SQL is applied.
VIGI AI is not connected to a real AI model. A server-side AI function and provider key are required; never place an AI secret in browser code.
Do not expose users' passwords to the owner. Supabase Auth must manage credentials.

## One required owner action
1. Open Supabase Dashboard → SQL Editor → New query.
2. Open `supabase-schema.sql` from this ZIP, copy the entire file, paste it into the SQL Editor and click Run.
3. If Supabase reports an error, send the error text or screenshot. Do not repeatedly run partial fragments.
4. Keep your Supabase database password and secret/service-role key private. The publishable key is intended for frontend use, but it does not grant database admin access.

## Publish
Back up the current GitHub repository first. Upload the files in this folder to the repository root and commit them to update GitHub Pages. This package does not automatically publish to your GitHub account.
