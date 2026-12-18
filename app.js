(() => {
  "use strict";

  const ACCOUNT_KEY = "vigi.account.v1";
  const DATA_KEY = "vigi.data.v1";
  const FORMAT = "vigi-encrypted-backup";
  const MAX_FILE_BYTES = 1024 * 1024;
  const DAILY_ASSISTANT_LIMIT = 100000;
  const DAILY_BUSINESS_LIMIT = 3;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const $ = id => document.getElementById(id);
  const authCard = $("authCard");
  let account = null;
  let data = null;
  let masterKey = null;
  let authMode = "login";
  let pendingRecoveryKey = null;
  let toastTimer;
  let installPrompt = null;
  let aiEngine = null;
  let aiLoading = false;
  let waitingWorker = null;

  const emptyData = () => ({
    diary: [],
    docs: [],
    trash: [],
    posts: [],
    profile: { bio: "A little space for you", followers: 128, following: 64, avatar: "" },
    notifications: [
      { id: "welcome", text: "Welcome to Vigi — a little space for you.", date: new Date().toISOString(), read: false }
    ],
    stories: [
      { id: "sample-1", name: "Aarav", color: "#82b5e3", caption: "A small bright moment.", createdAt: new Date().toISOString() },
      { id: "sample-2", name: "Mira", color: "#e7a6bd", caption: "Today felt a little softer.", createdAt: new Date().toISOString() },
      { id: "sample-3", name: "Nisha", color: "#92bea7", caption: "Made something with friends.", createdAt: new Date().toISOString() }
    ],
    socialViolations: 0,
    socialBlocked: false,
    business: [],
    assistantUsage: { day: "", count: 0 },
    businessUsage: { day: "", count: 0 }
  });

  function bytesToBase64(bytes) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
    }
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function randomBytes(length) {
    return crypto.getRandomValues(new Uint8Array(length));
  }

  function bytesToRecoveryText(bytes) {
    const hex = [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
    return hex.match(/.{1,4}/g).join(" ");
  }

  function recoveryTextToBytes(text) {
    const hex = text.replace(/[\s-]/g, "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error("Enter all 64 characters of your Vigi recovery key.");
    return new Uint8Array(hex.match(/.{2}/g).map(pair => Number.parseInt(pair, 16)));
  }

  async function deriveWrappingKey(secret, salt) {
    const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 260000, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function wrapMasterKey(keyToWrap, wrappingKey) {
    const iv = randomBytes(12);
    const raw = await crypto.subtle.exportKey("raw", keyToWrap);
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrappingKey, raw);
    return { iv: bytesToBase64(iv), value: bytesToBase64(new Uint8Array(encrypted)) };
  }

  async function unwrapMasterKey(wrapped, wrappingKey) {
    const raw = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(wrapped.iv) },
      wrappingKey,
      base64ToBytes(wrapped.value)
    );
    return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  }

  async function encryptPayload(payload, key) {
    const iv = randomBytes(12);
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      encoder.encode(JSON.stringify(payload))
    );
    return { iv: bytesToBase64(iv), value: bytesToBase64(new Uint8Array(encrypted)) };
  }

  async function decryptPayload(encrypted, key) {
    const raw = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(encrypted.iv) },
      key,
      base64ToBytes(encrypted.value)
    );
    return JSON.parse(decoder.decode(raw));
  }

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.style.opacity = "1";
    el.style.transform = "translateY(0)";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(7px)";
    }, 3200);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function formatDate(value, options = { month: "short", day: "numeric", year: "numeric" }) {
    return new Date(value).toLocaleDateString(undefined, options);
  }

  function currentDay() {
    const date = new Date();
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  }

  function dailyCount(usage) {
    return usage.day === currentDay() ? usage.count : 0;
  }

  function setAuthMode(mode) {
    authMode = mode;
    renderAuth();
  }

  function renderAuth(message = "") {
    const savedAccount = localStorage.getItem(ACCOUNT_KEY);
    if (authMode === "recovery") {
      authCard.innerHTML = `
        <div class="logo"><span class="logo-mark"><svg viewBox="0 0 20 20" fill="none"><path d="M4 10.2 8.3 14.5 16 6.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>vigi<span style="color:#e89ab8">.</span></div>
        <h1>Find your way back.</h1>
        <p>Use your 64-character recovery key to unlock your local account and set a new password.</p>
        <form id="recoveryForm">
          <div class="field"><label for="recoveryInput">Your Vigi recovery key</label><input id="recoveryInput" autocomplete="off" spellcheck="false" required placeholder="Paste your saved recovery key"></div>
          <div class="field"><label for="newPassword">Choose a new password</label><input id="newPassword" type="password" minlength="10" autocomplete="new-password" required placeholder="At least 10 characters"></div>
          <div class="field"><label for="confirmPassword">Repeat your new password</label><input id="confirmPassword" type="password" minlength="10" autocomplete="new-password" required placeholder="Enter it once more"></div>
          <button class="primary full" type="submit">Unlock and change password</button><p id="message" class="message">${escapeHtml(message)}</p>
        </form>
        <div class="notice"><strong>Keep your key safe.</strong> Vigi cannot reset your password by email or look up your recovery key. If you have lost both, your encrypted data cannot be recovered.</div>
        <div class="auth-switch"><button class="link-button" id="backToLogin">Back to sign in</button></div>`;
      $("recoveryForm").addEventListener("submit", recoverAccount);
      $("backToLogin").addEventListener("click", () => setAuthMode("login"));
      return;
    }

    if (authMode === "recovery-confirm") {
      authCard.innerHTML = `
        <div class="logo"><span class="logo-mark"><svg viewBox="0 0 20 20" fill="none"><path d="M4 10.2 8.3 14.5 16 6.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>vigi<span style="color:#e89ab8">.</span></div>
        <h1>One little key to keep.</h1>
        <p>This is your only recovery key. Save it somewhere private and offline. Anyone with it can unlock this Vigi account.</p>
        <div class="recovery-key" id="recoveryKeyText">${escapeHtml(pendingRecoveryKey || "")}</div>
        <label class="check-row"><input id="keySavedCheck" type="checkbox"> <span>I’ve saved this key somewhere safe. I understand Vigi can’t recover it for me.</span></label>
        <button class="primary full" id="finishSetup" type="button" disabled>Continue to Vigi</button>
        <div class="notice"><strong>Don’t share it.</strong> Your key can recover your account without your password. Vigi does not upload it anywhere.</div>`;
      $("keySavedCheck").addEventListener("change", event => { $("finishSetup").disabled = !event.target.checked; });
      $("finishSetup").addEventListener("click", () => {
        pendingRecoveryKey = null;
        enterApp();
      });
      return;
    }

    if (!savedAccount || authMode === "setup") {
      authMode = "setup";
      authCard.innerHTML = `
        <div class="logo"><span class="logo-mark"><svg viewBox="0 0 20 20" fill="none"><path d="M4 10.2 8.3 14.5 16 6.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>vigi<span style="color:#e89ab8">.</span></div>
        <h1>Make a little space.</h1>
        <p>Create your private Vigi on this device. Your password protects your diary, notes and files.</p>
        <form id="setupForm">
          <div class="field"><label for="displayName">What should we call you?</label><input id="displayName" maxlength="50" autocomplete="nickname" required placeholder="Your name"></div>
          <div class="field"><label for="loginId">Choose a username</label><input id="loginId" minlength="3" maxlength="32" autocomplete="username" required pattern="[A-Za-z0-9._\\-]+" placeholder="e.g. vaishnavi"><span class="chat-footnote">This username identifies your local Vigi profile.</span></div>
          <div class="field"><label for="setupPassword">Create a password</label><input id="setupPassword" type="password" minlength="10" autocomplete="new-password" required placeholder="At least 10 characters"></div>
          <div class="field"><label for="setupPasswordAgain">Repeat your password</label><input id="setupPasswordAgain" type="password" minlength="10" autocomplete="new-password" required placeholder="Enter it once more"></div>
          <button class="primary full" type="submit">Create my Vigi <span aria-hidden="true">↗</span></button><p id="message" class="message">${escapeHtml(message)}</p>
        </form>
        <div class="notice"><strong>A note about this preview:</strong> your data stays in this browser on this device. This is not a cloud-synced or professionally audited password manager.</div>`;
      $("setupForm").addEventListener("submit", createAccount);
      return;
    }

    const profile = JSON.parse(savedAccount);
    authCard.innerHTML = `
      <div class="logo"><span class="logo-mark"><svg viewBox="0 0 20 20" fill="none"><path d="M4 10.2 8.3 14.5 16 6.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>vigi<span style="color:#e89ab8">.</span></div>
      <h1>Welcome back${profile.name ? `, ${escapeHtml(profile.name)}` : ""}.</h1>
      <p>Your private little space is right where you left it.</p>
      <form id="loginForm">
        <div class="field"><label for="signInId">Username</label><input id="signInId" autocomplete="username" required value="${escapeHtml(profile.loginId || "")}" placeholder="Your Vigi username"></div>
        <div class="field"><label for="signInPassword">Password</label><input id="signInPassword" type="password" autocomplete="current-password" required placeholder="Your Vigi password"></div>
        <button class="primary full" type="submit">Unlock my Vigi <span aria-hidden="true">↗</span></button><p id="message" class="message">${escapeHtml(message)}</p>
      </form>
      <div class="auth-switch"><button class="link-button" id="forgotPassword">I have a recovery key</button></div>
      <div class="notice"><strong>Just this device.</strong> Your encrypted data isn't synced or backed up online. Use an encrypted backup if you need another copy.</div>`;
    $("loginForm").addEventListener("submit", login);
    $("forgotPassword").addEventListener("click", () => setAuthMode("recovery"));
  }

  async function createAccount(event) {
    event.preventDefault();
    const name = $("displayName").value.trim();
    const loginId = $("loginId").value.trim();
    const password = $("setupPassword").value;
    if (password !== $("setupPasswordAgain").value) return renderAuth("Those passwords don’t match yet.");
    if (password.length < 10) return renderAuth("Choose a password with at least 10 characters.");
    const submit = event.submitter || $("setupForm").querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Creating your encrypted space…";
    try {
      if (!crypto?.subtle) throw new Error("Secure encryption isn’t available in this browser. Open Vigi on localhost or a secure HTTPS site.");
      const salt = randomBytes(16);
      const recoveryBytes = randomBytes(32);
      const recoveryKey = await crypto.subtle.importKey("raw", recoveryBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
      masterKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
      const passwordKey = await deriveWrappingKey(password, salt);
      const wrappedPassword = await wrapMasterKey(masterKey, passwordKey);
      const wrappedRecovery = await wrapMasterKey(masterKey, recoveryKey);
      account = {
        version: 1,
        loginId,
        name,
        passwordSalt: bytesToBase64(salt),
        wrappedPassword,
        wrappedRecovery,
        createdAt: new Date().toISOString()
      };
      data = emptyData();
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
      await persistData();
      pendingRecoveryKey = bytesToRecoveryText(recoveryBytes);
      setAuthMode("recovery-confirm");
    } catch (error) {
      console.error("Could not create the local Vigi account.", error);
      submit.disabled = false;
      renderAuth(error.message || "Couldn’t create your account in this browser. Check available storage and try again.");
    }
  }

  async function login(event) {
    event.preventDefault();
    const profile = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null");
    if (!profile) return setAuthMode("setup");
    if ($("signInId").value.trim().toLowerCase() !== profile.loginId.toLowerCase()) return renderAuth("That sign-in ID doesn’t match this device’s Vigi profile.");
    const password = $("signInPassword").value;
    const submit = event.submitter || $("loginForm").querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Unlocking…";
    try {
      const passwordKey = await deriveWrappingKey(password, base64ToBytes(profile.passwordSalt));
      const unlockedKey = await unwrapMasterKey(profile.wrappedPassword, passwordKey);
      const encrypted = JSON.parse(localStorage.getItem(DATA_KEY) || "null");
      if (!encrypted) throw new Error("Vigi data is missing from this browser. Restore an encrypted backup if you have one.");
      const unlockedData = await decryptPayload(encrypted, unlockedKey);
      account = profile;
      masterKey = unlockedKey;
      data = { ...emptyData(), ...unlockedData };
      enterApp();
    } catch (error) {
      console.warn("Local Vigi unlock did not succeed.", error);
      submit.disabled = false;
      submit.textContent = "Unlock my Vigi ↗";
      $("message").textContent = error.message.includes("missing from this browser")
        ? error.message
        : "That password didn’t unlock this Vigi. Check it, or use your recovery key.";
    }
  }

  async function recoverAccount(event) {
    event.preventDefault();
    const profile = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null");
    if (!profile) return renderAuth("There isn’t a Vigi account on this device.");
    const newPassword = $("newPassword").value;
    if (newPassword !== $("confirmPassword").value) return renderAuth("Those new passwords don’t match yet.");
    const submit = event.submitter || $("recoveryForm").querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Checking your recovery key…";
    try {
      const recoveryBytes = recoveryTextToBytes($("recoveryInput").value);
      const recoveryWrappingKey = await crypto.subtle.importKey("raw", recoveryBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
      masterKey = await unwrapMasterKey(profile.wrappedRecovery, recoveryWrappingKey);
      const encrypted = JSON.parse(localStorage.getItem(DATA_KEY) || "null");
      if (!encrypted) throw new Error("Your encrypted Vigi data is missing from this browser.");
      data = { ...emptyData(), ...await decryptPayload(encrypted, masterKey) };
      const salt = randomBytes(16);
      const newWrappingKey = await deriveWrappingKey(newPassword, salt);
      account = {
        ...profile,
        passwordSalt: bytesToBase64(salt),
        wrappedPassword: await wrapMasterKey(masterKey, newWrappingKey)
      };
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
      await persistData();
      enterApp();
      toast("You’re back in. Your Vigi password has been updated.");
    } catch (error) {
      console.warn("Local Vigi recovery did not succeed.", error);
      submit.disabled = false;
      submit.textContent = "Unlock and change password";
      $("message").textContent = error.message.includes("64 characters") || error.message.includes("missing")
        ? error.message
        : "That recovery key didn’t unlock this Vigi. Check that you copied the whole key.";
    }
  }

  async function persistData() {
    if (!masterKey || !data) return;
    try {
      const encrypted = await encryptPayload(data, masterKey);
      localStorage.setItem(DATA_KEY, JSON.stringify(encrypted));
    } catch (error) {
      console.error("Could not save encrypted Vigi data.", error);
      toast("Vigi couldn’t save this change. Your browser may be out of storage space.");
      throw error;
    }
  }

  function enterApp() {
    if (!account || !data || !masterKey) return;
    $("authScreen").classList.add("hidden");
    $("appShell").classList.remove("hidden");
    $("userName").textContent = account.name || account.loginId;
    $("userAvatar").textContent = (account.name || account.loginId || "V").trim().charAt(0).toUpperCase();
    const profileName = $("profileName");
    const profileUsername = $("profileUsername");
    const profileAvatar = $("profileAvatar");
    if (profileName) profileName.textContent = account.name || "Vigi user";
    if (profileUsername) profileUsername.textContent = `@${account.loginId} · Vigi a little space for you`;
    if (profileAvatar) {
      if (data.profile?.avatar) {
        profileAvatar.textContent = "";
        profileAvatar.style.backgroundImage = `url(${data.profile.avatar})`;
        profileAvatar.style.backgroundSize = "cover";
        profileAvatar.style.backgroundPosition = "center";
      } else profileAvatar.textContent = (account.name || account.loginId || "V").trim().charAt(0).toUpperCase();
    }
    const hour = new Date().getHours();
    $("topGreeting").textContent = hour < 12 ? "Good morning" : hour < 18 ? "Hello, take a moment" : "Good evening";
    $("dateChip").textContent = new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    updateUsageLabels();
    renderAll();
    showView("home");
  }

  async function lockApp() {
    try { await persistData(); } catch { /* The save error has already been shown. */ }
    account = null;
    data = null;
    masterKey = null;
    $("appShell").classList.add("hidden");
    $("authScreen").classList.remove("hidden");
    setAuthMode("login");
  }

  function showView(name) {
    document.querySelectorAll(".view").forEach(view => view.classList.toggle("active", view.id === `view-${name}`));
    document.querySelectorAll("[data-view]").forEach(button => button.classList.toggle("active", button.dataset.view === name));
    const labels = { home: "A little space for you", assistant: "A friendly little helper", social: "Share when you’re ready", reels: "Short moments", business: "For your next good idea", diary: "A page that’s just for you", vault: "Keep things secure" };
    $("todayGreeting").textContent = labels[name] || labels.home;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function navigateTo(name) {
    showView(name);
    if (name === "assistant") renderChat();
  }

  function addToTrash(type, item) {
    data.trash.unshift({ type, item, deletedAt: new Date().toISOString() });
  }

  function renderAll() {
    renderDiary();
    renderDocs();
    renderPosts();
    renderBusiness();
    renderActivity();
    renderChat();
    renderHome();
    renderReels();
    $("diaryCount").textContent = data.diary.length;
    $("docCount").textContent = data.docs.length;
    $("trashCount").textContent = data.trash.length ? `(${data.trash.length})` : "";
  }

  function renderActivity() {
    const items = [
      ...data.diary.map(item => ({ title: item.title || "A diary page", date: item.updatedAt || item.createdAt, view: "diary", color: "#e5a5bd" })),
      ...data.docs.map(item => ({ title: item.name, date: item.createdAt, view: "vault", color: "#81b99e" })),
      ...data.posts.map(item => ({ title: "Social post draft", date: item.createdAt, view: "social", color: "#7faee0" }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 4);
    const container = $("activityList");
    if (!items.length) {
      container.innerHTML = '<div class="activity-empty">A quiet little corner — add a diary page or a post when you’re ready.</div>';
      return;
    }
    container.innerHTML = items.map(item => `<button class="activity-row" data-go="${item.view}" style="width:100%;border:0;background:white;text-align:left;cursor:pointer"><i class="activity-dot" style="background:${item.color}"></i><span style="min-width:0;flex:1"><span class="activity-name">${escapeHtml(item.title)}</span><span class="activity-date">${formatDate(item.date)}</span></span><span style="color:#a7b2bb">↗</span></button>`).join("");
  }

  function renderHome() {
    if (!account || !data) return;
    const profilePosts = $("profilePosts");
    const profileFollowers = $("profileFollowers");
    const profileFollowing = $("profileFollowing");
    if (profilePosts) profilePosts.textContent = data.posts.length;
    if (profileFollowers) profileFollowers.textContent = data.profile?.followers || 128;
    if (profileFollowing) profileFollowing.textContent = data.profile?.following || 64;
    const homeFeed = $("homeFeed");
    if (homeFeed) {
      const moments = [...data.posts].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 8);
      homeFeed.innerHTML = moments.length
        ? moments.map(post => `<article class="card social-post"><div class="social-post-head"><div class="feed-avatar">${escapeHtml((account.name || "V").charAt(0).toUpperCase())}</div><div class="social-post-meta"><div class="feed-author">${escapeHtml(account.name || account.loginId)}</div><div class="feed-time">${formatDate(post.createdAt)} · ${escapeHtml(post.type || "post")}</div></div></div>${post.media ? `<div class="social-post-media">${post.media.startsWith("data:video") ? `<video src="${post.media}" controls playsinline></video>` : `<img src="${post.media}" alt="Shared moment">`}</div>` : ""}<div class="social-post-copy"><p class="social-caption">${escapeHtml(post.text)}</p><div class="social-actions"><button class="social-action" data-go="social">♡ ${post.likes || 0}</button><button class="social-action" data-go="social">Comments ${(post.comments || []).length}</button><button class="social-action" data-go="social">Share</button><button class="social-action" data-go="social">Open</button></div></div></article>`).join("")
        : '<div class="empty-state">Your first moment can start here. Share a post or reel.</div>';
    }
    const stories = $("homeStories");
    if (stories) {
      stories.innerHTML = `<button class="story" data-go="social"><span class="story-ring"><span class="story-avatar">＋</span></span><span class="story-name">My story</span></button>` +
        (data.stories || []).map(story => `<button class="story" data-view-story="${story.id}"><span class="story-ring"><span class="story-avatar" style="background:${story.color || "#d98da9"}">${escapeHtml(story.name.charAt(0).toUpperCase())}</span></span><span class="story-name">${escapeHtml(story.name)}</span></button>`).join("");
    }
    const notifications = $("notificationList");
    if (notifications) {
      const items = data.notifications || [];
      notifications.innerHTML = items.length
        ? items.map(item => `<div class="activity-row"><i class="activity-dot"></i><span><span class="activity-name">${escapeHtml(item.text)}</span><span class="activity-date">${formatDate(item.date)}</span></span></div>`).join("")
        : '<div class="activity-empty">No new notifications.</div>';
    }
  }

  function renderReels() {
    const feed = $("reelsFeed");
    if (!feed) return;
    const reels = data.posts.filter(post => post.type === "reel");
    feed.innerHTML = reels.length
      ? reels.map(post => `<article class="card social-post"><div class="social-post-head"><div class="feed-avatar">${escapeHtml((account.name || "V").charAt(0).toUpperCase())}</div><div class="social-post-meta"><div class="feed-author">${escapeHtml(account.name || account.loginId)}</div><div class="feed-time">${formatDate(post.createdAt)} · Reel</div></div></div>${post.media ? `<div class="social-post-media">${post.media.startsWith("data:video") ? `<video src="${post.media}" controls playsinline></video>` : `<img src="${post.media}" alt="Reel">`}</div>` : ""}<div class="social-post-copy"><p class="social-caption">${escapeHtml(post.text)}</p><div class="social-actions"><button class="social-action" data-like-post="${post.id}">♡ ${post.likes || 0}</button><button class="social-action" data-focus-comment="${post.id}">Comment</button><button class="social-action" data-share-post="${post.id}">Share</button><button class="social-action" data-report-post="${post.id}">Report</button></div></div></article>`).join("")
      : '<div class="empty-state">No reels yet. Open Social hub, choose Reel, add a photo or video, then share.</div>';
  }

  function renderDiary() {
    const container = $("diaryList");
    const entries = [...data.diary].sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
    if (!entries.length) {
      container.innerHTML = '<div class="empty-state">No pages yet. This space is yours whenever you feel like writing.</div>';
      return;
    }
    container.innerHTML = entries.map(item => `<article class="entry-card"><div class="entry-top"><div><div class="entry-title">${escapeHtml(item.title || "A diary page")}</div><div class="entry-date">${formatDate(item.updatedAt || item.createdAt)}</div></div><div class="entry-actions"><button class="tiny-button" data-delete="diary" data-id="${item.id}" aria-label="Move diary page to recently removed">Move to recently removed</button></div></div><p class="entry-text">${escapeHtml(item.body)}</p></article>`).join("");
  }

  function renderDocs() {
    const docs = $("docList");
    if (!data.docs.length) docs.innerHTML = '<div class="empty-state">Your safe space is empty for now. Add a small file or a text document above.</div>';
    else docs.innerHTML = data.docs.map(item => `<article class="entry-card doc-row"><div class="doc-file">${escapeHtml((item.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase())}</div><div class="doc-details"><div class="doc-name">${escapeHtml(item.name)}</div><div class="doc-size">${formatBytes(item.size)} · ${formatDate(item.createdAt)}</div></div><button class="tiny-button" data-download="${item.id}">Download</button><button class="tiny-button danger" data-delete="docs" data-id="${item.id}" aria-label="Move ${escapeHtml(item.name)} to recently removed">Remove</button></article>`).join("");
    const trash = $("trashList");
    if (!data.trash.length) trash.innerHTML = '<div class="empty-state">Nothing here. Items you remove will wait here until you restore or permanently remove them.</div>';
    else trash.innerHTML = data.trash.map(entry => `<article class="entry-card doc-row"><div class="doc-file" style="color:#c48a9c;background:#fff2f6">↶</div><div class="doc-details"><div class="doc-name">${escapeHtml(trashItemName(entry))}</div><div class="doc-size">${formatDate(entry.deletedAt)} · waiting for you</div></div><button class="tiny-button" data-restore="${entry.item.id}">Restore</button><button class="tiny-button danger" data-purge="${entry.item.id}">Delete forever</button></article>`).join("");
  }

  function trashItemName(entry) {
    if (entry.type === "docs") return entry.item.name;
    if (entry.type === "diary") return entry.item.title || "A diary page";
    if (entry.type === "posts") return "A social post";
    return "A saved item";
  }

  function formatBytes(size) {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  function renderPosts() {
    const feed = $("postFeed");
    if (!data.posts) data.posts = [];
    renderStories();
    if (!data.posts.length) {
      feed.innerHTML = '<div class="empty-state">No moments yet. Share a post, reel or story from this device.</div>';
      return;
    }
    feed.innerHTML = [...data.posts].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map(post => `
      <article class="card social-post" data-post-id="${post.id}">
        <div class="social-post-head"><div class="feed-avatar">${escapeHtml((account.name || "V").charAt(0).toUpperCase())}</div><div class="social-post-meta"><div class="feed-author">${escapeHtml(account.name || account.loginId)}</div><div class="feed-time">${formatDate(post.createdAt)} · ${escapeHtml(post.type || "post")}</div></div><button class="tiny-button danger" data-delete="posts" data-id="${post.id}">Remove</button></div>
        ${post.media ? `<div class="social-post-media">${post.media.startsWith("data:video") ? `<video src="${post.media}" controls playsinline></video>` : `<img src="${post.media}" alt="${escapeHtml(post.text.slice(0, 80) || "Shared image")}">`}<span class="${post.type === "reel" ? "reel-badge" : "story-badge"}">${post.type === "reel" ? "REEL" : post.type === "story" ? "STORY" : "POST"}</span></div>` : ""}
        <div class="social-post-copy">
          <p class="social-caption"><strong>${escapeHtml(account.name || account.loginId)}</strong> ${escapeHtml(post.text)}</p>
          <div class="social-actions">
            <button class="social-action ${post.liked ? "active" : ""}" data-like-post="${post.id}">♡ <span>${post.likes || 0}</span></button>
            <button class="social-action" data-focus-comment="${post.id}">Comment <span>${(post.comments || []).length}</span></button>
            <button class="social-action" data-share-post="${post.id}">Share <span>${post.shares || 0}</span></button>
            <button class="social-action" data-report-post="${post.id}">Report</button>
          </div>
          <div class="comment-list">${(post.comments || []).map(comment => `<div class="comment"><strong>${escapeHtml(comment.name)}</strong> ${escapeHtml(comment.text)}</div>`).join("")}</div>
          <form class="comment-form" data-comment-form="${post.id}"><input maxlength="180" placeholder="Write a comment…" aria-label="Write a comment"><button class="tiny-button" type="submit">Post</button></form>
        </div>
      </article>`).join("");
  }

  function renderStories() {
    const strip = $("storyStrip");
    if (!strip) return;
    const stories = [...(data.stories || [])];
    strip.innerHTML = `<button class="story" data-add-story><span class="story-ring"><span class="story-avatar" style="background:linear-gradient(145deg,#76aee1,#a98ce5)">＋</span></span><span class="story-name">Add story</span></button>` +
      stories.map(story => `<button class="story" data-view-story="${story.id}"><span class="story-ring"><span class="story-avatar" style="background:${story.color || "#82b5e3"}">${escapeHtml(story.name.charAt(0).toUpperCase())}</span></span><span class="story-name">${escapeHtml(story.name)}</span></button>`).join("");
  }

  function renderBusiness() {
    const list = $("businessList");
    if (!data.business.length) {
      list.innerHTML = '<div class="empty-state">Your business prompts will be saved here, privately on this device.</div>';
      return;
    }
    list.innerHTML = [...data.business].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map(item => `<article class="entry-card"><div class="entry-title">${escapeHtml(item.business)}</div><div class="entry-date">${formatDate(item.createdAt)}</div><p class="entry-text"><strong>Your question:</strong> ${escapeHtml(item.question)}<br><br><strong>A place to start:</strong> ${escapeHtml(item.answer)}</p></article>`).join("");
  }

  function renderChat() {
    const container = $("chatMessages");
    if (!container) return;
    const messages = JSON.parse(sessionStorage.getItem("vigi.chat") || "[]");
    if (!messages.length) {
      container.innerHTML = '<div class="chat-bubble"><div class="chat-meta">Vigi · local preview</div>Hi! I’m glad you’re here. I can help you brainstorm, write a little something, or turn a big thought into a smaller next step. What’s on your mind?</div>';
    } else {
      container.innerHTML = messages.map(message => `<div class="chat-bubble${message.from === "you" ? " user" : ""}"><div class="chat-meta">${message.from === "you" ? "You" : "Vigi · local preview"}</div>${escapeHtml(message.text)}</div>`).join("");
    }
    container.scrollTop = container.scrollHeight;
    updateUsageLabels();
  }

  function updateUsageLabels() {
    if (!data) return;
    const assistantLeft = Math.max(0, DAILY_ASSISTANT_LIMIT - dailyCount(data.assistantUsage || {}));
    const businessLeft = Math.max(0, DAILY_BUSINESS_LIMIT - dailyCount(data.businessUsage || {}));
    if ($("aiUsage")) $("aiUsage").textContent = "Free on-device AI";
    if ($("businessUsage")) $("businessUsage").textContent = `${businessLeft} of ${DAILY_BUSINESS_LIMIT} tips left today`;
  }

  function friendlyReply(prompt) {
    const text = prompt.toLowerCase();
    if (/business|customer|sell|price|market|shop|client|brand/.test(text)) return "That sounds worth exploring. Try starting small: who is this for, what do they need most, and what’s one low-cost way to learn whether your idea helps? Pick one tiny next step, not the whole staircase.";
    if (/post|instagram|social|caption|youtube|facebook/.test(text)) return "Let’s make it sound like you. Try this little shape: open with one honest sentence, share the detail you care about, and finish with an easy question. Draft it here, read it once out loud, and only share when it feels right.";
    if (/plan|today|week|organize|overwhelm|busy/.test(text)) return "Let’s make the day feel lighter. Write down everything on your mind, circle the one thing that matters most, and choose a first step you can do in ten minutes. The rest can wait its turn.";
    if (/idea|creative|design|make|create|inspire/.test(text)) return "Ooh, let’s play with it. What if you combine something you already love with one small problem you keep noticing? Write three messy versions, choose the most surprising one, and test it with a real person.";
    if (/sad|stress|anxious|hard|lonely|tired/.test(text)) return "I’m sorry it feels heavy right now. You don’t have to solve it all in one go. If you can, take a breath and name one small thing that would make the next few minutes gentler. I’m here to help you think it through.";
    if (/write|email|message|words|bio|intro/.test(text)) return "Let’s make the first draft easy: say what you want the reader to know, why it matters, and what they can do next. Don’t worry about making it perfect yet — a warm, clear first version is a lovely place to start.";
    return "Thanks for telling me. Let’s take it one step at a time: what part feels most important to you, and what would a small, kind next step look like? I can help you brainstorm, plan, or find the words.";
  }

  function moderateSocialText(text) {
    const lowered = String(text).toLowerCase();
    const blocked = [
      /\b(kill|murder|bomb|shoot|stab|poison)\b/,
      /\b(nude|naked|sexual|porn|xxx)\b/,
      /\b(hate|racist|rape)\b/
    ];
    for (const pattern of blocked) {
      if (pattern.test(lowered)) return { safe: false, reason: "This post was blocked by Vigi’s safety rule. It may contain illegal, hateful or adult-explicit content." };
    }
    return { safe: true, reason: "" };
  }

  async function loadLocalAi(onProgress) {
    if (aiEngine) return aiEngine;
    if (!navigator.gpu) throw new Error("This browser needs WebGPU for on-device AI. Chrome or Edge on a recent phone/computer works best.");
    if (aiLoading) {
      await new Promise(resolve => { waitingWorker = resolve; });
      return aiEngine;
    }
    aiLoading = true;
    try {
      const webllm = await import("https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm/+esm");
      aiEngine = await webllm.CreateMLCEngine(
        "Llama-3.2-1B-Instruct-q4f16_1-MLC",
        { initProgressCallback: progress => onProgress?.(progress.text || "Preparing Vigi AI…") }
      );
      return aiEngine;
    } finally {
      aiLoading = false;
      waitingWorker?.();
      waitingWorker = null;
    }
  }

  function countWords(value) {
    return value.trim().split(/\s+/).filter(Boolean).length;
  }

  async function verifyPasswordPrompt() {
    const password = window.prompt("Enter your Vigi password to confirm this action:");
    if (password === null) return false;
    try {
      const wrappingKey = await deriveWrappingKey(password, base64ToBytes(account.passwordSalt));
      await unwrapMasterKey(account.wrappedPassword, wrappingKey);
      return true;
    } catch {
      toast("That password didn’t unlock this Vigi.");
      return false;
    }
  }

  function renderBackup() {
    return JSON.stringify({ format: FORMAT, version: 1, account, data: JSON.parse(localStorage.getItem(DATA_KEY)) }, null, 2);
  }

  function downloadTextFile(name, text, mime = "application/json") {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportBackup() {
    try {
      await persistData();
      downloadTextFile(`vigi-backup-${new Date().toISOString().slice(0, 10)}.vigi-backup`, renderBackup());
      toast("Encrypted backup downloaded. Keep it somewhere private and offline.");
    } catch {
      toast("Vigi couldn’t create a backup. Check your available browser storage.");
    }
  }

  async function importBackup(file) {
    if (file.size > 5 * 1024 * 1024) return toast("That backup file is larger than this preview can import.");
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed.format !== FORMAT || parsed.version !== 1 || !parsed.account?.wrappedPassword || !parsed.data?.iv) {
        throw new Error("This doesn’t look like a Vigi encrypted backup.");
      }
      if (!window.confirm("Import this backup? It will replace Vigi’s current data on this device.")) return;
      const password = window.prompt("Enter the password for this backup:");
      if (password === null) return;
      const wrappingKey = await deriveWrappingKey(password, base64ToBytes(parsed.account.passwordSalt));
      const importedKey = await unwrapMasterKey(parsed.account.wrappedPassword, wrappingKey);
      const importedData = { ...emptyData(), ...await decryptPayload(parsed.data, importedKey) };
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(parsed.account));
      localStorage.setItem(DATA_KEY, JSON.stringify(parsed.data));
      account = parsed.account;
      masterKey = importedKey;
      data = importedData;
      renderAll();
      toast("Your encrypted backup is open on this device.");
    } catch (error) {
      console.warn("Vigi backup could not be imported.", error);
      toast(error.message.includes("Quota") ? "Not enough browser storage to import this backup." : "This backup could not be opened. Check the file and password.");
    } finally {
      $("backupFile").value = "";
    }
  }

  function isSafeFileType(file) {
    const allowed = new Set(["txt", "pdf", "png", "jpg", "jpeg", "webp", "doc", "docx", "csv", "md"]);
    return allowed.has((file.name.split(".").pop() || "").toLowerCase());
  }

  function toBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("The selected file couldn’t be read."));
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.readAsDataURL(file);
    });
  }

  function decodeDataUrl(dataUrl) {
    const [meta, base64] = dataUrl.split(",");
    const mime = meta.match(/data:([^;]+)/)?.[1] || "application/octet-stream";
    return { mime, bytes: base64ToBytes(base64) };
  }

  function openView(viewName) {
    if (!["home", "assistant", "social", "business", "diary", "vault"].includes(viewName)) return;
    navigateTo(viewName);
  }

  document.addEventListener("click", async event => {
    const navigation = event.target.closest("[data-view]");
    if (navigation) return openView(navigation.dataset.view);
    const go = event.target.closest("[data-go]");
    if (go) return openView(go.dataset.go);

    const remove = event.target.closest("[data-delete]");
    if (remove) {
      const { id, delete: type } = remove.dataset;
      if (!await verifyPasswordPrompt()) return;
      const list = data[type];
      const index = list.findIndex(item => item.id === id);
      if (index < 0) return toast("That item is no longer here.");
      addToTrash(type, list.splice(index, 1)[0]);
      await persistData();
      renderAll();
      return toast("Moved to Recently removed. Restore it with your Vigi password.");
    }

    const restore = event.target.closest("[data-restore]");
    if (restore) {
      if (!await verifyPasswordPrompt()) return;
      const index = data.trash.findIndex(item => item.item.id === restore.dataset.restore);
      if (index < 0) return toast("That item is no longer in Recently removed.");
      const [entry] = data.trash.splice(index, 1);
      if (!Array.isArray(data[entry.type])) return toast("This saved item can’t be restored.");
      data[entry.type].push(entry.item);
      await persistData();
      renderAll();
      return toast("Restored to your Vigi.");
    }

    const purge = event.target.closest("[data-purge]");
    if (purge) {
      if (!await verifyPasswordPrompt()) return;
      if (!window.confirm("Permanently remove this item from Vigi? This can’t be undone.")) return;
      data.trash = data.trash.filter(item => item.item.id !== purge.dataset.purge);
      await persistData();
      renderAll();
      return toast("Item permanently removed from Vigi.");
    }

    const approve = event.target.closest("[data-approve]");
    if (approve) {
      const post = data.posts.find(item => item.id === approve.dataset.approve);
      if (!post) return;
      if (!window.confirm("Approve this draft? It will be marked ready in Vigi, but it will NOT be published to a social network.")) return;
      post.approved = true;
      post.approvedAt = new Date().toISOString();
      await persistData();
      renderAll();
      return toast("Approved and saved here. Nothing was posted.");
    }

    const like = event.target.closest("[data-like-post]");
    if (like) {
      const post = data.posts.find(item => item.id === like.dataset.likePost);
      if (!post) return;
      post.liked = !post.liked;
      post.likes = Math.max(0, (post.likes || 0) + (post.liked ? 1 : -1));
      await persistData();
      renderPosts();
      return;
    }

    const commentFocus = event.target.closest("[data-focus-comment]");
    if (commentFocus) {
      const card = document.querySelector(`[data-post-id="${commentFocus.dataset.focusComment}"]`);
      card?.querySelector(".comment-form input")?.focus();
      return;
    }

    const share = event.target.closest("[data-share-post]");
    if (share) {
      const post = data.posts.find(item => item.id === share.dataset.sharePost);
      if (!post) return;
      post.shares = (post.shares || 0) + 1;
      await persistData();
      renderPosts();
      const shareText = `Vigi moment: ${post.text}`;
      try {
        if (navigator.share) await navigator.share({ title: "Vigi", text: shareText });
        else if (navigator.clipboard) await navigator.clipboard.writeText(shareText);
      } catch { /* Sharing can be cancelled without affecting the local count. */ }
      return;
    }

    const report = event.target.closest("[data-report-post]");
    if (report) {
      if (window.confirm("Report this post for review? The demo will hide it locally so you can choose to remove it.")) {
        data.posts = data.posts.filter(item => item.id !== report.dataset.reportPost);
        await persistData();
        renderPosts();
        toast("Post reported and hidden in this demo.");
      }
      return;
    }

    const viewStory = event.target.closest("[data-view-story]");
    if (viewStory) {
      const story = (data.stories || []).find(item => item.id === viewStory.dataset.viewStory);
      if (story) {
        $("storyViewerName").textContent = story.name;
        $("storyViewerAvatar").textContent = story.name.charAt(0).toUpperCase();
        $("storyViewerCaption").textContent = story.caption;
        $("storyModal").classList.add("show");
      }
      return;
    }

    const addStory = event.target.closest("[data-add-story]");
    if (addStory) {
      navigateTo("social");
      $("postType").value = "story";
      $("postInput").focus();
      toast("Write a caption, optionally add a photo or video, then choose Share.");
      return;
    }

    const download = event.target.closest("[data-download]");
    if (download) {
      const doc = data.docs.find(item => item.id === download.dataset.download);
      if (!doc) return toast("That file isn’t in your Vigi anymore.");
      const { mime, bytes } = decodeDataUrl(doc.content);
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      const link = document.createElement("a");
      link.href = url;
      link.download = doc.name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    if (event.target.closest("[data-export]")) return exportBackup();
    const suggestion = event.target.closest("[data-prompt]");
    if (suggestion) {
      navigateTo("assistant");
      $("chatInput").value = suggestion.dataset.prompt;
      $("chatInput").focus();
    }
  });

  $("diaryForm").addEventListener("submit", async event => {
    event.preventDefault();
    const title = $("diaryTitle").value.trim();
    const body = $("diaryBody").value.trim();
    if (!body) return toast("Add a little something before saving your page.");
    data.diary.unshift({ id: crypto.randomUUID(), title: title || "A diary page", body, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    await persistData();
    $("diaryTitle").value = "";
    $("diaryBody").value = "";
    renderAll();
    toast("Your diary page is safely saved on this device.");
  });

  $("postInput").addEventListener("input", event => { $("postCount").textContent = event.target.value.length; });
  $("postForm").addEventListener("submit", async event => {
    event.preventDefault();
    const text = $("postInput").value.trim();
    const type = $("postType").value;
    const file = $("postMedia").files?.[0];
    if (!text && !file) return toast("Write a little something or choose a photo/video first.");
    if (file && file.size > 5 * 1024 * 1024) return toast("Choose a photo or video smaller than 5 MB.");
    const moderation = moderateSocialText(text);
    if (!moderation.safe) {
      data.socialViolations = (data.socialViolations || 0) + 1;
      if (data.socialViolations >= 3) data.socialBlocked = true;
      await persistData();
      return toast(moderation.reason + (data.socialBlocked ? " Social sharing is paused on this device." : ""));
    }
    if (data.socialBlocked) return toast("Social sharing is paused after repeated community-rule violations.");
    let media = "";
    if (file) media = await toBase64(file).then(base64 => `data:${file.type || "application/octet-stream"};base64,${base64}`);
    const post = {
      id: crypto.randomUUID(),
      text: text || (type === "reel" ? "A new reel" : type === "story" ? "A new story" : "A new moment"),
      type,
      media,
      createdAt: new Date().toISOString(),
      likes: 0,
      liked: false,
      shares: 0,
      comments: []
    };
    data.posts.unshift(post);
    if (type === "story") data.stories.unshift({ id: crypto.randomUUID(), name: account.name || account.loginId, color: "#82b5e3", caption: post.text, createdAt: post.createdAt });
    await persistData();
    $("postInput").value = "";
    $("postMedia").value = "";
    $("postCount").textContent = "0";
    $("postCount").textContent = "0";
    renderAll();
    toast(type === "reel" ? "Reel shared to this local Vigi feed." : type === "story" ? "Story added to this local Vigi feed." : "Post shared to this local Vigi feed.");
  });

  document.addEventListener("submit", async event => {
    const form = event.target.closest("[data-comment-form]");
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector("input");
    const text = input.value.trim();
    if (!text) return;
    const post = data.posts.find(item => item.id === form.dataset.commentForm);
    if (!post) return;
    const moderation = moderateSocialText(text);
    if (!moderation.safe) {
      data.socialViolations = (data.socialViolations || 0) + 1;
      if (data.socialViolations >= 3) data.socialBlocked = true;
      await persistData();
      return toast(moderation.reason);
    }
    post.comments = post.comments || [];
    post.comments.push({ name: account.name || account.loginId, text });
    await persistData();
    input.value = "";
    renderPosts();
  });

  $("businessForm").addEventListener("submit", async event => {
    event.preventDefault();
    const used = dailyCount(data.businessUsage || {});
    if (used >= DAILY_BUSINESS_LIMIT) return toast("You’ve used today’s 3 starter tips. Your limit resets tomorrow.");
    const business = $("businessType").value.trim();
    const question = $("businessQuestion").value.trim();
    if (!business || !question) return toast("Add your business idea and a question first.");
    const lowered = question.toLowerCase();
    let answer = "Talk to one potential customer this week. Ask about their current experience and listen for a small problem your idea could solve.";
    if (/price|cost|charge|profit|budget/.test(lowered)) answer = "List your direct costs first, then compare your offer with a few similar options. Ask a potential customer what value they see before deciding on a price.";
    else if (/market|customer|audience|people|sell/.test(lowered)) answer = "Write a one-sentence description of the person you hope to help. Have three short conversations with people like them before investing in a bigger launch.";
    else if (/social|post|instagram|content|brand/.test(lowered)) answer = "Share one useful, honest tip related to your work. Invite a real question, then use the replies to learn what your audience wants to know next.";
    else if (/start|idea|first|begin/.test(lowered)) answer = "Try the smallest version of your idea with one real person. Decide in advance what you want to learn and what feedback would change your next step.";
    const today = currentDay();
    data.businessUsage = { day: today, count: used + 1 };
    data.business.unshift({ id: crypto.randomUUID(), business, question, answer, createdAt: new Date().toISOString() });
    await persistData();
    $("businessQuestion").value = "";
    renderAll();
    toast("A small starter prompt is ready. Think of it as a place to begin, not expert advice.");
  });

  $("chatForm").addEventListener("submit", async event => {
    event.preventDefault();
    const text = $("chatInput").value.trim();
    if (!text) return;
    const used = dailyCount(data.assistantUsage || {});
    if (used >= DAILY_ASSISTANT_LIMIT) return toast("The local AI limit has been reached.");
    if (countWords(text) > 100) return toast("For this preview, keep each message to 100 words or fewer.");
    const messages = JSON.parse(sessionStorage.getItem("vigi.chat") || "[]");
    messages.push({ from: "you", text });
    messages.push({ from: "vigi", text: "Vigi is thinking…" });
    sessionStorage.setItem("vigi.chat", JSON.stringify(messages));
    data.assistantUsage = { day: currentDay(), count: used + 1 };
    $("chatInput").value = "";
    renderChat();
    await persistData();
    try {
      const engine = await loadLocalAi(progressText => {
        const latest = JSON.parse(sessionStorage.getItem("vigi.chat") || "[]");
        const last = latest.at(-1);
        if (last?.from === "vigi") {
          last.text = progressText;
          sessionStorage.setItem("vigi.chat", JSON.stringify(latest));
          renderChat();
        }
      });
      const localMessages = [
        { role: "system", content: "You are Vigi, a warm, respectful, practical and friendly AI assistant. Give concise helpful answers. Never help with illegal, hateful or explicit content." },
        ...messages.map(message => ({ role: message.from === "you" ? "user" : "assistant", content: message.text }))
      ];
      const reply = await engine.chat.completions.create({ messages: localMessages, temperature: 0.7, max_tokens: 260 });
      const latest = JSON.parse(sessionStorage.getItem("vigi.chat") || "[]");
      latest.at(-1).text = reply.choices?.[0]?.message?.content?.trim() || friendlyReply(text);
      sessionStorage.setItem("vigi.chat", JSON.stringify(latest));
      renderChat();
    } catch (error) {
      const latest = JSON.parse(sessionStorage.getItem("vigi.chat") || "[]");
      latest.at(-1).text = `${friendlyReply(text)}\n\nOn-device AI is not available yet: ${error.message}`;
      sessionStorage.setItem("vigi.chat", JSON.stringify(latest));
      renderChat();
    }
  });

  $("docForm").addEventListener("submit", async event => {
    event.preventDefault();
    const file = $("docFile").files[0];
    if (!file) return toast("Choose a small document first.");
    if (!isSafeFileType(file)) return toast("This preview accepts text, PDF, image, Word, CSV and Markdown files.");
    if (file.size > MAX_FILE_BYTES) return toast("That file is over the 1 MB preview limit.");
    try {
      const content = await toBase64(file);
      data.docs.unshift({
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        mime: file.type || "application/octet-stream",
        content: `data:${file.type || "application/octet-stream"};base64,${content}`,
        createdAt: new Date().toISOString()
      });
      await persistData();
      $("docFile").value = "";
      renderAll();
      toast("Saved encrypted on this device. Keep a separate backup too.");
    } catch (error) {
      console.error("The selected file could not be saved.", error);
      toast("Vigi couldn’t save this file. Check available browser storage and try again.");
    }
  });

  $("backupFile").addEventListener("change", event => {
    if (event.target.files?.[0]) importBackup(event.target.files[0]);
  });

  $("logoutButton").addEventListener("click", lockApp);
  $("lockTop").addEventListener("click", lockApp);
  $("profileAvatarInput")?.addEventListener("change", async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return toast("Choose a profile photo smaller than 2 MB.");
    try {
      const base64 = await toBase64(file);
      data.profile = data.profile || {};
      data.profile.avatar = `data:${file.type || "image/jpeg"};base64,${base64}`;
      await persistData();
      renderHome();
      const profileAvatar = $("profileAvatar");
      if (profileAvatar) {
        profileAvatar.textContent = "";
        profileAvatar.style.backgroundImage = `url(${data.profile.avatar})`;
        profileAvatar.style.backgroundSize = "cover";
        profileAvatar.style.backgroundPosition = "center";
      }
      toast("Profile photo updated.");
    } catch {
      toast("The profile photo couldn’t be saved.");
    }
  });
  $("closeStory")?.addEventListener("click", () => $("storyModal").classList.remove("show"));
  $("storyModal")?.addEventListener("click", event => {
    if (event.target === $("storyModal")) $("storyModal").classList.remove("show");
  });
  $("refreshApp")?.addEventListener("click", () => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.ready.then(() => toast("Vigi is refreshed and ready."));
    else toast("Vigi is refreshed.");
    setTimeout(() => window.location.reload(), 180);
  });
  $("openNotifications")?.addEventListener("click", () => {
    if (data.notifications) data.notifications.forEach(item => { item.read = true; });
    persistData();
    const dot = document.querySelector(".notification-dot");
    if (dot) dot.style.display = "none";
    renderHome();
    toast("Notifications marked as read.");
  });
  $("homeSearch")?.addEventListener("input", event => {
    const query = event.target.value.trim().toLowerCase();
    const feed = $("homeFeed");
    if (!feed) return;
    if (!query) return renderHome();
    const matches = data.posts.filter(post =>
      post.text.toLowerCase().includes(query) ||
      (account.name || "").toLowerCase().includes(query) ||
      (account.loginId || "").toLowerCase().includes(query)
    );
    feed.innerHTML = matches.length
      ? matches.map(post => `<article class="card feed-card"><div class="feed-author">${escapeHtml(account.name || account.loginId)}</div><p class="feed-body">${escapeHtml(post.text)}</p></article>`).join("")
      : '<div class="empty-state">No Vigi moments match that search.</div>';
  });
  $("inviteButton").addEventListener("click", async () => {
    if (location.protocol === "file:" || ["localhost", "127.0.0.1"].includes(location.hostname)) {
      return toast("To invite friends, Vigi needs to be hosted online first. Your local preview stays just on this device.");
    }
    const shareData = { title: "Vigi", text: "Take a look at Vigi, a little space to plan, write and keep things safe.", url: location.href };
    try {
      if (navigator.share) await navigator.share(shareData);
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareData.text} ${shareData.url}`);
        toast("Invite link copied. Friends can open Vigi when it’s hosted online.");
      } else {
        toast("Once Vigi is hosted online, copy its address to invite a friend.");
      }
    } catch (error) {
      if (error.name !== "AbortError") toast("Vigi couldn’t open the share sheet. You can copy its address instead.");
    }
  });
  $("installButton").addEventListener("click", async () => {
    if (!installPrompt) return toast("Use your browser’s Install app or Add to Home Screen option.");
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $("installButton").classList.add("hidden");
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && window.innerWidth <= 700) {
      document.activeElement?.blur();
    }
  });

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    if ($("installButton")) $("installButton").classList.remove("hidden");
  });

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").then(registration => {
      let updateWorker = null;
      registration.addEventListener("updatefound", () => {
        updateWorker = registration.installing;
        updateWorker?.addEventListener("statechange", () => {
          if (updateWorker.state === "installed" && navigator.serviceWorker.controller) {
            $("updateBanner")?.classList.add("show");
          }
        });
      });
      $("updateButton")?.addEventListener("click", () => {
        navigator.serviceWorker.getRegistration().then(current => current?.waiting?.postMessage({ type: "SKIP_WAITING" }));
        window.location.reload();
      });
    }).catch(error => console.warn("Vigi offline support couldn’t be registered.", error));
    navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload());
  }

  if (!crypto?.subtle) renderAuth("This browser needs a secure connection to create an encrypted Vigi. Use localhost or a secure HTTPS site.");
  else renderAuth();
})();
