# VIGI — refreshed project package

## What is updated in this package
- Main navigation is fixed to this exact order on desktop and mobile: **Home, Chats, Search, Business, Profile**.
- “Business Hub” is shortened to **Business** in the navigation and page heading.
- The separate Social Hub and Settings entries are removed from the main menu. Chats opens the existing Chats area; Profile opens the existing profile and settings area.
- VIGI uses **Light Mode only** with a clean white/off-white, mint and teal palette. The dark-mode switch is removed.
- An original compact teal VIGI swoosh/V wordmark and matching app icon replace the older metallic circular logo.
- VIGI AI and Notifications remain separate floating icons, not main-menu items.
- The login screen includes **Forgot password? Use recovery key**. The existing secure local recovery flow lets the user set a new password after entering the 64-character recovery key.
- The existing local encrypted diary, document storage, story editor, AI screen, business record drafts and encrypted backup flows are retained.
- Service-worker cache version is refreshed so the new assets can load after deployment.

## Important: what is not yet a live cloud feature
This is a static GitHub Pages app with local-first account storage. A front-end package alone cannot safely activate the following services. They require a real backend, provider credentials, database policies, deployment and end-to-end tests:

- **Forgot password by email/mobile OTP:** not available in this local encrypted account model. Recovery is through the user's saved 64-character recovery key. If both the password and recovery key are lost, encrypted local data cannot be recovered.
- **Chats between VIGI users:** the current Chats screen is not a live multi-user messaging service. Realtime messages, media transfer, read receipts, chat lock, archive, block/report and backup need authenticated cloud accounts and database/RLS policies.
- **Search:** the existing search UI cannot find other VIGI accounts or shared posts until a shared user/content directory is deployed.
- **Social posts, reels and stories:** local drafts/stories do not automatically become public to other VIGI users. Public feeds, follows, likes, comments and moderation need a backend.
- **Instagram/Facebook/YouTube:** connection controls are not OAuth integrations. Each platform needs registered developer apps, approved API permissions and secure server-side token handling.
- **Business:** current records are local drafts, not a complete cloud accounting system. GST-compliant invoices, stock ledger, party balances, payment tracking, PDF templates, staff access and multiple businesses need database design, tax validation and testing.
- **VIGI AI:** the browser calls the configured Supabase Edge Function. The function must be deployed and its server-side AI secret configured. Image generation is not implemented by this static package. Do not put provider secrets in `supabase-config.js`.
- **Notifications:** the current UI does not provide cloud push or realtime notifications.

These limitations are stated so that the interface does not falsely promise that an unconnected feature is already working.

## Password recovery
1. On the login screen, choose **Forgot password? Use recovery key**.
2. Enter the saved 64-character recovery key.
3. Set and confirm a new password.
4. The app unlocks the local encrypted data and updates the password wrapper.

The recovery key is created once during account setup. Save it offline in a secure place. It cannot be recreated by VIGI.

## Deploy to GitHub Pages
1. Download and extract this ZIP.
2. Back up the existing GitHub repository.
3. Upload the contents of the extracted folder to the root of `Vaishnaviagg-ops/vigi-demo`, replacing the matching project files and folders.
4. Commit the changes.
5. Confirm GitHub Pages is configured to deploy from the repository's intended Actions workflow.
6. Open the live site and hard-refresh with **Ctrl + Shift + R**. If an old icon remains, close the VIGI tab/app and reopen it; remove and reinstall an old home-screen shortcut if needed.

## Supabase / VIGI AI
The package includes the existing Supabase config and Edge Function. Confirm the Supabase project URL is correct, deploy `supabase/functions/vigi-ai/index.ts`, and configure the provider key in Supabase Edge Function Secrets. Never place a secret API key in the public browser config.

Do not run `supabase-schema.sql` blindly. Review the schema and row-level security policies before enabling shared user, chat, social or business data.
