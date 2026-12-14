"use strict";

const hostedGiftId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hostedPhotoLimit = 50_000;

async function compressHostedPhoto(source) {
  const image = new Image();
  image.src = source;
  try {
    await image.decode();
  } catch {
    throw new Error("This photo could not be opened. Try a JPEG, PNG, or WebP image.");
  }
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  const longest = Math.max(image.naturalWidth, image.naturalHeight);
  for (const dimension of [1200, 960, 768, 600, 480, 360, 256, 160, 80, 40, 20]) {
    const scale = Math.min(1, dimension / longest);
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.7, 0.58, 0.45]) {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= hostedPhotoLimit) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""));
      }
    }
  }
  throw new Error("This photo could not be compressed to 50 KB. Try a different photo.");
}

async function saveHostedGift(payload, sources, endpoint = "/api/gifts") {
  const photos = Object.create(null);
  for (const [key, source] of Object.entries(sources)) {
    photos[key] = await compressHostedPhoto(source);
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payload, photos })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !hostedGiftId.test(result.id || "")) {
    throw new Error(result.error || "Sharing is temporarily unavailable. Please try again.");
  }
  return result;
}
