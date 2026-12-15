"use strict";

const adminUI = { ready: false, request: 0, data: null, giftOffset: 0, profileOffset: 0, giftMore: false, profileMore: false };
let editingAdminGift = "";
let editingAdminProfile = null;
const adminElement = id => document.getElementById(id);

function adminFormatDate(value) {
  if (!Number.isFinite(Number(value))) return "—";
  return new Date(Number(value)).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function adminFormatBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1_000) return bytes + " B";
  if (bytes < 1_000_000) return (bytes / 1_000).toFixed(bytes < 10_000 ? 1 : 0) + " KB";
  return (bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0) + " MB";
}

function adminCell(text, secondary) {
  const td = document.createElement("td");
  if (secondary === undefined) {
    td.textContent = text || "—";
    return td;
  }
  const strong = document.createElement("strong");
  strong.textContent = text || "—";
  const small = document.createElement("small");
  small.textContent = secondary || "";
  td.append(strong, small);
  return td;
}

function adminPill(text, state) {
  const span = document.createElement("span");
  span.className = "admin-pill";
  span.textContent = text;
  if (state) span.dataset.state = state;
  return span;
}

function adminEmptyRow(tbody, columns, message) {
  const row = document.createElement("tr");
  const cell = document.createElement("td");
  cell.colSpan = columns;
  cell.className = "admin-empty";
  cell.textContent = message;
  row.append(cell);
  tbody.replaceChildren(row);
}

function adminActionButton(label, action, id, destructive = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-ghost" + (destructive ? " admin-delete" : "");
  button.textContent = label;
  button.dataset.adminAction = action;
  button.dataset.recordId = id;
  return button;
}

function renderAdminStats(data) {
  const summary = data.summary || {};
  const stats = [
    { label: "Profiles", value: summary.profiles || 0, note: (summary.google_profiles || 0) + " Google · " + Math.max(0, (summary.profiles || 0) - (summary.google_profiles || 0)) + " direct" },
    { label: "Gift records", value: summary.gifts || 0, note: (summary.active_gifts || 0) + " active links · " + (summary.saved_gift_links || 0) + " saved to profiles" },
    { label: "Live game rooms", value: summary.active_rooms || 0, note: "Temporary rooms that have not expired" }
  ];
  const fragment = document.createDocumentFragment();
  for (const stat of stats) {
    const card = document.createElement("article");
    card.className = "admin-stat";
    const label = document.createElement("small");
    label.textContent = stat.label;
    const value = document.createElement("strong");
    value.textContent = stat.value;
    const note = document.createElement("span");
    note.textContent = stat.note;
    card.append(label, value, note);
    fragment.append(card);
  }
  adminElement("adminStats").replaceChildren(fragment);
  renderAdminResourceUsage(data);
}

function renderAdminResourceUsage(data) {
  const storage = data.storage || {};
  const databaseUsed = Math.max(0, Number(storage.usedBytes) || 0);
  const databaseLimit = Math.max(1, Number(storage.limitBytes) || 500_000_000);
  const databasePercent = Math.min(100, databaseUsed / databaseLimit * 100);
  const memory = data.memory || {};
  const memoryLimit = Math.max(1, Number(memory.limitBytes) || 128_000_000);
  const memoryUsed = Math.max(0, Number(memory.usedBytes) || 0);
  const memoryAvailable = Math.max(0, Number(memory.availableBytes) || memoryLimit - memoryUsed);
  const memoryPercent = Math.min(100, memoryUsed / memoryLimit * 100);
  const panel = document.createElement("section");
  panel.className = "admin-resource-panel";
  panel.setAttribute("aria-labelledby", "adminResourceTitle");
  const heading = document.createElement("header");
  heading.className = "admin-resource-heading";
  const title = document.createElement("h2");
  title.id = "adminResourceTitle";
  title.textContent = "Database & memory";
  const intro = document.createElement("p");
  intro.textContent = "D1 database storage and Cloudflare Worker memory capacity.";
  heading.append(title, intro);
  const grid = document.createElement("div");
  grid.className = "admin-resource-grid";

  const databaseCard = document.createElement("article");
  databaseCard.className = "admin-resource-card";
  const databaseHeader = document.createElement("h3");
  databaseHeader.textContent = "Database storage";
  const databaseGauge = document.createElement("div");
  databaseGauge.className = "admin-gauge admin-gauge-database";
  databaseGauge.setAttribute("role", "progressbar");
  databaseGauge.setAttribute("aria-label", "D1 database storage used");
  databaseGauge.setAttribute("aria-valuemin", "0");
  databaseGauge.setAttribute("aria-valuemax", "100");
  databaseGauge.setAttribute("aria-valuenow", databasePercent.toFixed(4));
  databaseGauge.style.setProperty("--gauge-value", databasePercent + "%");
  const databaseGaugeText = document.createElement("div");
  databaseGaugeText.className = "admin-gauge-center";
  const databaseValue = document.createElement("strong");
  databaseValue.textContent = adminFormatBytes(databaseUsed);
  const databaseCaption = document.createElement("span");
  databaseCaption.textContent = (databasePercent > 0 && databasePercent < 0.01 ? "<0.01%" : databasePercent.toFixed(2) + "%") + " used";
  databaseGaugeText.append(databaseValue, databaseCaption);
  databaseGauge.append(databaseGaugeText);
  const databaseNote = document.createElement("p");
  databaseNote.className = "admin-resource-note";
  databaseNote.textContent = adminFormatBytes(storage.remainingBytes) + " remaining of " + adminFormatBytes(databaseLimit) + " per database";
  databaseCard.append(databaseHeader, databaseGauge, databaseNote);

  const memoryCard = document.createElement("article");
  memoryCard.className = "admin-resource-card";
  const memoryHeader = document.createElement("h3");
  memoryHeader.textContent = "Worker memory";
  const memoryGauge = document.createElement("div");
  memoryGauge.className = "admin-gauge admin-gauge-memory";
  memoryGauge.style.setProperty("--gauge-value", memoryPercent + "%");
  const memoryGaugeText = document.createElement("div");
  memoryGaugeText.className = "admin-gauge-center";
  const memoryValue = document.createElement("strong");
  memoryValue.textContent = memory.available ? adminFormatBytes(memoryUsed) : "No data";
  const memoryCaption = document.createElement("span");
  memoryCaption.textContent = memory.available ? "P99 used · 1 hour" : "recent usage";
  memoryGaugeText.append(memoryValue, memoryCaption);
  memoryGauge.append(memoryGaugeText);
  if (memory.available) {
    memoryGauge.setAttribute("role", "progressbar");
    memoryGauge.setAttribute("aria-label", "Worker memory use at P99 over the last hour");
    memoryGauge.setAttribute("aria-valuemin", "0");
    memoryGauge.setAttribute("aria-valuemax", "100");
    memoryGauge.setAttribute("aria-valuenow", memoryPercent.toFixed(2));
    memoryGauge.setAttribute("aria-valuetext", adminFormatBytes(memoryUsed) + " used, " + adminFormatBytes(memoryAvailable) + " available of " + adminFormatBytes(memoryLimit));
  } else {
    memoryGauge.setAttribute("role", "img");
    memoryGauge.setAttribute("aria-label", "No recent Worker memory data. Limit: " + adminFormatBytes(memoryLimit));
  }
  const memoryNote = document.createElement("p");
  memoryNote.className = "admin-resource-note";
  memoryNote.textContent = memory.available
    ? adminFormatBytes(memoryAvailable) + " available of " + adminFormatBytes(memoryLimit) + " per isolate · highest P99 sample in the last hour"
    : "128 MB per-isolate limit · no recent readings from Cloudflare Metrics";
  memoryCard.append(memoryHeader, memoryGauge, memoryNote);

  grid.append(databaseCard, memoryCard);
  panel.append(heading, grid);
  adminElement("adminResourceUsage").replaceChildren(panel);
}

function renderAdminGifts(query = "") {
  const tbody = adminElement("adminGiftRows");
  const gifts = adminUI.data?.gifts || [];
  const needle = query.trim().toLocaleLowerCase();
  const rows = gifts.filter(gift => [gift.title, gift.kind, gift.recipient, gift.sender, gift.owner, gift.id]
    .some(value => String(value || "").toLocaleLowerCase().includes(needle)));
  adminElement("adminGiftNote").textContent = "Latest " + gifts.length + " gift records" + (needle ? " · " + rows.length + " match" : "");
  if (!rows.length) return adminEmptyRow(tbody, 8, gifts.length ? "No recent gifts match that search." : "No gift records yet.");
  const fragment = document.createDocumentFragment();
  for (const gift of rows) {
    const row = document.createElement("tr");
    row.append(adminCell(gift.title, String(gift.kind || "gift").replace(/^./, char => char.toUpperCase()) + " · " + gift.id.slice(0, 8)));
    row.append(adminCell(gift.recipient || "—", gift.sender ? "From " + gift.sender : undefined));
    row.append(adminCell(gift.owner));
    row.append(adminCell(adminFormatDate(gift.created)));
    const expires = adminCell(adminFormatDate(gift.expires));
    expires.append(document.createTextNode(" "));
    expires.append(adminPill(gift.expires > Date.now() ? "Active" : "Expired", gift.expires > Date.now() ? "active" : "expired"));
    row.append(expires);
    row.append(adminCell((gift.photoCount || 0) + " photos", adminFormatBytes(gift.photoBytes) + " media · " + adminFormatBytes(gift.payloadBytes) + " text"));
    const linkCell = document.createElement("td");
    const link = document.createElement("a");
    link.href = gift.path;
    link.textContent = "Open";
    link.setAttribute("aria-label", "Open shared gift " + gift.title);
    linkCell.append(link);
    row.append(linkCell);
    const actions = document.createElement("td");
    actions.className = "admin-actions";
    actions.append(adminActionButton("Edit", "edit-gift", gift.id), adminActionButton("Delete", "delete-gift", gift.id, true));
    row.append(actions);
    fragment.append(row);
  }
  tbody.replaceChildren(fragment);
}

function renderAdminProfiles(query = "") {
  const tbody = adminElement("adminProfileRows");
  const profiles = adminUI.data?.profiles || [];
  const needle = query.trim().toLocaleLowerCase();
  const rows = profiles.filter(profile => [profile.first_name, profile.last_name, profile.email, profile.phone, profile.sign_in]
    .some(value => String(value || "").toLocaleLowerCase().includes(needle)));
  adminElement("adminProfileNote").textContent = "Latest " + profiles.length + " profile records" + (needle ? " · " + rows.length + " match" : "");
  if (!rows.length) return adminEmptyRow(tbody, 6, profiles.length ? "No profiles match that search." : "No profiles yet.");
  const fragment = document.createDocumentFragment();
  for (const profile of rows) {
    const row = document.createElement("tr");
    row.append(adminCell([profile.first_name, profile.last_name].filter(Boolean).join(" "), profile.email || "No email on file"));
    const signIn = document.createElement("td");
    signIn.append(adminPill(profile.sign_in || "Direct"));
    row.append(signIn);
    row.append(adminCell(profile.phone || "—"));
    row.append(adminCell(adminFormatDate(profile.created_at)));
    row.append(adminCell(profile.linked_gifts || 0, profile.last_gift ? "Last gift " + adminFormatDate(profile.last_gift) : "No saved gifts"));
    const actions = document.createElement("td");
    actions.className = "admin-actions";
    actions.append(adminActionButton("Edit", "edit-profile", profile.id), adminActionButton("Delete", "delete-profile", profile.id, true));
    row.append(actions);
    fragment.append(row);
  }
  tbody.replaceChildren(fragment);
}

function wireAdminDashboard() {
  if (adminUI.ready) return;
  adminUI.ready = true;
  adminElement("adminRefresh").addEventListener("click", loadAdminDashboard);
  adminElement("adminGiftSearch").addEventListener("input", event => renderAdminGifts(event.currentTarget.value));
  adminElement("adminProfileSearch").addEventListener("input", event => renderAdminProfiles(event.currentTarget.value));
  adminElement("adminGiftMore").addEventListener("click", () => loadMoreAdmin("gifts"));
  adminElement("adminProfileMore").addEventListener("click", () => loadMoreAdmin("profiles"));
  adminElement("adminGiftRows").addEventListener("click", handleAdminAction);
  adminElement("adminProfileRows").addEventListener("click", handleAdminAction);
  adminElement("adminGiftForm").addEventListener("submit", saveAdminGift);
  adminElement("adminProfileForm").addEventListener("submit", saveAdminProfile);
  document.querySelectorAll("[data-close-admin-dialog]").forEach(button => {
    button.addEventListener("click", () => button.closest("dialog").close());
  });
}

async function loadMoreAdmin(type) {
  const isGifts = type === "gifts";
  const button = adminElement(isGifts ? "adminGiftMore" : "adminProfileMore");
  const key = isGifts ? "gifts" : "profiles";
  const offsetKey = isGifts ? "giftOffset" : "profileOffset";
  button.disabled = true;
  try {
    const result = await adminRequest("/api/admin/" + key + "?offset=" + adminUI[offsetKey]);
    adminUI.data[key].push(...result.results);
    adminUI[offsetKey] += result.results.length;
    adminUI[isGifts ? "giftMore" : "profileMore"] = result.hasMore;
    button.hidden = !result.hasMore;
    if (isGifts) renderAdminGifts(adminElement("adminGiftSearch").value);
    else renderAdminProfiles(adminElement("adminProfileSearch").value);
  } catch (error) {
    adminElement("adminStatus").textContent = error.message || "More records could not be loaded.";
  } finally { button.disabled = false; }
}

async function adminRequest(path, options = {}) {
  const response = await fetch(path, {
    cache: "no-store",
    credentials: "same-origin",
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "The requested change could not be saved.");
  return result;
}

async function handleAdminAction(event) {
  const button = event.target.closest("[data-admin-action]");
  if (!button) return;
  const { adminAction: action, recordId: id } = button.dataset;
  button.disabled = true;
  try {
    if (action === "edit-gift") {
      const result = await adminRequest("/api/admin/gifts/" + encodeURIComponent(id));
      editingAdminGift = id;
      adminElement("adminGiftPayload").value = JSON.stringify(result.payload, null, 2);
      adminElement("adminGiftError").textContent = "";
      adminElement("adminGiftDialog").showModal();
    } else if (action === "edit-profile") {
      editingAdminProfile = adminUI.data.profiles.find(profile => profile.id === id);
      if (!editingAdminProfile) throw new Error("Refresh the dashboard and try again.");
      adminElement("adminProfileFirst").value = editingAdminProfile.first_name || "";
      adminElement("adminProfileLast").value = editingAdminProfile.last_name || "";
      adminElement("adminProfilePhone").value = editingAdminProfile.phone || "";
      const direct = editingAdminProfile.sign_in === "Direct";
      adminElement("adminProfileEmailLabel").hidden = !direct;
      adminElement("adminProfileEmail").value = direct ? editingAdminProfile.email || "" : "";
      adminElement("adminProfileHelp").textContent = direct
        ? "Update the profile name, contact email, or phone."
        : "Update the profile name or phone. The verified Google sign-in address stays unchanged.";
      adminElement("adminProfileError").textContent = "";
      adminElement("adminProfileDialog").showModal();
    } else if (action === "delete-gift") {
      const gift = adminUI.data.gifts.find(item => item.id === id);
      if (!window.confirm("Permanently delete “" + (gift?.title || "this gift") + "”, its uploaded photos, and saved-profile links? The share link will stop working. This cannot be undone.")) return;
      await adminRequest("/api/admin/gifts/" + encodeURIComponent(id), { method: "DELETE" });
      adminElement("adminStatus").textContent = "Gift deleted.";
      await loadAdminDashboard();
    } else if (action === "delete-profile") {
      const profile = adminUI.data.profiles.find(item => item.id === id);
      if (!window.confirm("Permanently delete the profile for “" + [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") + "”? Its sign-in sessions and saved-gift history will be removed. Shared gifts remain available until they expire and become anonymous. This cannot be undone.")) return;
      const result = await adminRequest("/api/admin/profiles/" + encodeURIComponent(id), { method: "DELETE" });
      adminElement("adminStatus").textContent = result.sharedGiftsRemain
        ? "Profile deleted. Its shared gifts remain active anonymously until expiry."
        : "Profile deleted.";
      await loadAdminDashboard();
    }
  } catch (error) {
    adminElement("adminStatus").textContent = error.message || "The requested action failed.";
  } finally {
    button.disabled = false;
  }
}

async function saveAdminGift(event) {
  event.preventDefault();
  const button = adminElement("adminGiftSave");
  const errorBox = adminElement("adminGiftError");
  button.disabled = true;
  errorBox.textContent = "";
  try {
    const payload = JSON.parse(adminElement("adminGiftPayload").value);
    await adminRequest("/api/admin/gifts/" + encodeURIComponent(editingAdminGift), {
      method: "PATCH", body: JSON.stringify({ payload })
    });
    adminElement("adminGiftDialog").close();
    adminElement("adminStatus").textContent = "Gift changes saved.";
    await loadAdminDashboard();
  } catch (error) {
    errorBox.textContent = error instanceof SyntaxError ? "Enter valid JSON to save this gift." : error.message;
  } finally { button.disabled = false; }
}

async function saveAdminProfile(event) {
  event.preventDefault();
  if (!editingAdminProfile) return;
  const button = adminElement("adminProfileSave");
  const errorBox = adminElement("adminProfileError");
  button.disabled = true;
  errorBox.textContent = "";
  try {
    const direct = editingAdminProfile.sign_in === "Direct";
    await adminRequest("/api/admin/profiles/" + encodeURIComponent(editingAdminProfile.id), {
      method: "PATCH",
      body: JSON.stringify({
        first_name: adminElement("adminProfileFirst").value,
        last_name: adminElement("adminProfileLast").value,
        email: direct ? adminElement("adminProfileEmail").value : undefined,
        phone: adminElement("adminProfilePhone").value
      })
    });
    adminElement("adminProfileDialog").close();
    adminElement("adminStatus").textContent = "Profile changes saved.";
    await loadAdminDashboard();
  } catch (error) {
    errorBox.textContent = error.message || "Profile changes could not be saved.";
  } finally { button.disabled = false; }
}

async function loadAdminDashboard() {
  wireAdminDashboard();
  const request = ++adminUI.request;
  const status = adminElement("adminStatus");
  const notice = adminElement("adminLoginNotice");
  const dashboard = adminElement("adminDashboard");
  notice.hidden = true;
  dashboard.hidden = true;
  status.textContent = "Loading protected studio data…";
  adminElement("adminRefresh").disabled = true;
  try {
    const response = await fetch("/api/admin/overview", { cache: "no-store", credentials: "same-origin" });
    const result = await response.json().catch(() => ({}));
    if (request !== adminUI.request) return;
    if (response.status === 401 || response.status === 403) {
      status.textContent = "";
      notice.replaceChildren();
      const message = document.createElement("span");
      message.textContent = response.status === 401
        ? "Sign in with the admin Google account to view the private dashboard. "
        : "This Google account does not have admin access. Sign out and use the configured admin account. ";
      const link = document.createElement("a");
      link.href = "/api/auth/google";
      link.textContent = "Continue with Google";
      notice.append(message, link);
      notice.hidden = false;
      return;
    }
    if (!response.ok) throw new Error(result.error || "Admin data could not be loaded.");
    adminUI.data = result;
    adminUI.giftOffset = result.gifts.length;
    adminUI.profileOffset = result.profiles.length;
    adminUI.giftMore = result.gifts.length === 100;
    adminUI.profileMore = result.profiles.length === 100;
    adminElement("adminGiftMore").hidden = !adminUI.giftMore;
    adminElement("adminProfileMore").hidden = !adminUI.profileMore;
    renderAdminStats(result);
    renderAdminGifts(adminElement("adminGiftSearch").value);
    renderAdminProfiles(adminElement("adminProfileSearch").value);
    adminElement("adminGiftNote").textContent += " · showing newest records";
    adminElement("adminProfileNote").textContent += " · showing newest records";
    dashboard.hidden = false;
    status.textContent = "Updated " + adminFormatDate(result.updated) + ".";
  } catch (error) {
    if (request === adminUI.request) status.textContent = error.message || "Admin data could not be loaded.";
  } finally {
    if (request === adminUI.request) adminElement("adminRefresh").disabled = false;
  }
}

window.showAdminDashboard = loadAdminDashboard;
