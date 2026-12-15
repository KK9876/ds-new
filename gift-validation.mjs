const photoKey = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;

export function validatedGift(input) {
  if (!input || !["gift", "mini", "invite", "museum"].includes(input.kind)) return null;
  const id = input.kind === "invite" ? input.inviteId : input.id;
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) return null;
  const payload = { kind: input.kind, version: 1 };
  for (const key of ["id", "inviteId", "title", "cat", "to", "from", "msg", "memory",
    "date", "theme", "plan", "place", "when", "dateVal", "timeVal"]) {
    if (input[key] == null) continue;
    if (typeof input[key] !== "string") return null;
    payload[key] = input[key];
  }
  if (input.answers != null) {
    if (typeof input.answers !== "object" || Array.isArray(input.answers)) return null;
    payload.answers = Object.create(null);
    for (const [key, value] of Object.entries(input.answers)) {
      if (!photoKey.test(key) || typeof value !== "string") return null;
      payload.answers[key] = value;
    }
  }
  if (input.pages != null) {
    if (input.id !== "from-scratch" || !Array.isArray(input.pages) || input.pages.length > 30) return null;
    payload.pages = [];
    for (const page of input.pages) {
      if (!page || ["heading", "message", "sticker"].some(key => typeof page[key] !== "string")) return null;
      if (page.style != null && !["message", "envelope", "photo"].includes(page.style)) return null;
      payload.pages.push({ heading: page.heading, message: page.message, sticker: page.sticker, ...(page.style ? { style: page.style } : {}) });
    }
  }
  if (input.kind === "museum") {
    if (!Array.isArray(input.exhibits) || input.exhibits.length < 1 || input.exhibits.length > 8) return null;
    payload.exhibits = [];
    for (const exhibit of input.exhibits) {
      if (!exhibit || typeof exhibit.title !== "string" || typeof exhibit.caption !== "string" ||
          exhibit.title.length > 60 || exhibit.caption.length > 200) return null;
      payload.exhibits.push({ title: exhibit.title, caption: exhibit.caption });
    }
  }
  return payload;
}
