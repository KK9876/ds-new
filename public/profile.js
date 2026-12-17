"use strict";

const profileUI = { ready: false, request: 0, next: null };
const profileElement = id => document.getElementById(id);
function profileInitials(first, last) {
  return [first, last].map(name => Array.from((name || "").trim())[0] || "").join("").toLocaleUpperCase();
}

function profileName(profile) {
  return [profile?.first_name, profile?.last_name].filter(Boolean).join(" ");
}

function paintProfileBadge(profile) {
  const display = profile;
  const name = profileName(display);
  const initials = profileInitials(display?.first_name, display?.last_name);
  const badge = profileElement("profileShortcut");
  profileElement("profileShortcutName").textContent = name || "Profile";
  profileElement("profileShortcutInitials").textContent = initials;
  profileElement("profileShortcutInitials").hidden = !initials;
  badge.classList.toggle("has-initials", Boolean(initials));
  badge.setAttribute("aria-label", name ? "Open profile for " + name : "Open your profile");
}

function displayProfile(profile) {
  profileElement("profileAccount").hidden = false;
  profileElement("profileName").textContent = profileName(profile) || "Your account";
  profileElement("profileInitials").textContent = profileInitials(profile.first_name, profile.last_name);
}
async function refreshProfileBadge() {
  try {
    const { profile } = await profileRequest("/api/profile");
    paintProfileBadge(profile);
  } catch { /* The shortcut still opens the profile page for a retry. */ }
}

function profileStatus(message) {
  profileElement("profileStatus").textContent = message;
}

async function profileRequest(path, data) {
  const options = data === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
  };
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Something went wrong. Please try again.");
  return result;
}

async function profileAction(button, operation) {
  button.disabled = true;
  try { await operation(); }
  catch (error) { profileStatus(error.message); }
  finally { button.disabled = false; }
}

function showAuthForm(signup) {
  profileElement("profileForm").hidden = !signup;
  profileElement("profileLoginForm").hidden = signup;
  profileElement("profileAuthTitle").textContent = signup ? "Create an account" : "Sign in";
  profileElement("profileAuthToggle").textContent = signup ? "Already have an account? Sign in" : "Create an account";
}

async function completeProfileAuth(profile) {
  paintProfileBadge(profile);
  profileElement("profileForm").reset();
  profileElement("profileLoginForm").reset();
  if (!window.resumePendingGiftShare || !await window.resumePendingGiftShare()) showProfile("#/profile");
}

function wireProfile() {
  if (profileUI.ready) return;
  profileUI.ready = true;
  profileElement("profileGoogle").onclick = event => {
    if (event.currentTarget.getAttribute("aria-disabled") === "true") event.preventDefault();
  };
  profileElement("profileAuthToggle").onclick = () => {
    showAuthForm(profileElement("profileForm").hidden);
    profileStatus("");
  };
  profileElement("profileLoginForm").onsubmit = event => {
    event.preventDefault();
    profileAction(profileElement("profileLogin"), async () => {
      const { profile } = await profileRequest("/api/auth/login", {
        email: profileElement("loginEmail").value,
        password: profileElement("loginPassword").value
      });
      await completeProfileAuth(profile);
    });
  };
  profileElement("profileForm").onsubmit = event => {
    event.preventDefault();
    profileAction(profileElement("profileSend"), async () => {
      const signup = {
        email: profileElement("profileEmail").value,
        firstName: profileElement("profileFirst").value, lastName: profileElement("profileLast").value,
        phone: profileElement("profilePhone").value, password: profileElement("profilePassword").value
      };
      const { profile } = await profileRequest("/api/auth/signup", signup);
      await completeProfileAuth(profile);
    });
  };
  profileElement("profileLogout").onclick = event => profileAction(event.currentTarget, async () => {
    await profileRequest("/api/auth/logout", {});
    paintProfileBadge(null);
    profileElement("profileForm").reset();
    showProfile("#/profile");
  });
  profileElement("profileMore").onclick = event => profileAction(event.currentTarget, async () => {
    await loadProfileGifts(profileUI.request, profileUI.next);
  });
}

async function loadProfileGifts(request, cursor) {
  const params = cursor ? "?before=" + encodeURIComponent(cursor) : "";
  const result = await profileRequest("/api/profile/gifts" + params);
  if (request !== profileUI.request) return;
  const list = profileElement("profileGifts");
  for (const gift of result.gifts) {
    const row = document.createElement("li");
    const details = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = gift.title;
    details.append(title);
    if (gift.expires <= Date.now()) {
      const expired = document.createElement("small");
      expired.textContent = "Link expired";
      details.append(expired);
    }
    const anchor = document.createElement("a");
    anchor.textContent = "Click here";
    anchor.setAttribute("aria-label", "Click here to open " + gift.title);
    anchor.href = gift.path;
    row.append(details, anchor);
    list.append(row);
  }
  profileElement("profileEmpty").hidden = list.children.length !== 0;
  profileUI.next = result.next;
  profileElement("profileMore").hidden = !result.next;
}

async function showProfile(route) {
  wireProfile();
  const request = ++profileUI.request;
  profileElement("profileAdminLink").hidden = true;
  profileElement("profileAuth").hidden = true;
  profileElement("profileAccount").hidden = true;
  profileElement("profileGifts").replaceChildren();
  profileElement("profileEmpty").hidden = true;
  profileElement("profileMore").hidden = true;
  profileStatus("Loading your profile…");
  try {
    const { profile, methods, admin } = await profileRequest("/api/profile");
    if (request !== profileUI.request) return;
    paintProfileBadge(profile);
    profileStatus("");
    if (!profile) {
      showAuthForm(false);
      profileElement("profileAuth").hidden = false;
      profileElement("profileGoogle").setAttribute("aria-disabled", String(!methods.google));
      if (route.endsWith("/google-error")) profileStatus("Google sign-in didn’t finish. Try again with your Gmail address.");
      return;
    }
    displayProfile(profile);
    profileElement("profileAdminLink").hidden = !admin;
    profileElement("profileEmpty").textContent = "Gift links you create while signed in will appear here.";
    if (window.resumePendingGiftShare && await window.resumePendingGiftShare()) return;
    await loadProfileGifts(request, null);
  } catch (error) {
    if (request === profileUI.request) profileStatus(error.message);
  }
}
