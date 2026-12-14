"use strict";

let giftFileSource;
const giftFileArt = new Map();

function giftFileJSON(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

async function giftFileFetch(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("Could not load " + path);
  return response;
}

function giftFileDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function giftFileImage(path) {
  const blob = await (await giftFileFetch(path)).blob();
  if (!blob.type.startsWith("image/")) throw new Error("Could not load image " + path);
  if (blob.size < 140000) return giftFileDataURL(blob);
  const image = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 960 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const smaller = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", .88));
    return giftFileDataURL(smaller && smaller.size < blob.size ? smaller : blob);
  } finally {
    image.close();
  }
}

function giftFileLoadImage(path) {
  if (!giftFileArt.has(path)) {
    giftFileArt.set(path, giftFileImage(path).catch(error => {
      giftFileArt.delete(path);
      throw error;
    }));
  }
  return giftFileArt.get(path);
}

async function giftFileRuntime() {
  const [page, css, scenes, storage] = await Promise.all(
    ["./index.html", "./mini-scenes.css", "./mini-scenes.js", "./gift-storage.js"]
      .map(async path => (await giftFileFetch(path)).text())
  );
  const doc = new DOMParser().parseFromString(page, "text/html");
  doc.querySelectorAll("link[href^='https:'],script[src^='https:'],script[src='./gift-file.js'],script[src='./profile.js'],script[src='./game-room.js']")
    .forEach(element => element.remove());
  const style = doc.createElement("style");
  style.textContent = css;
  doc.querySelector("link[href='./mini-scenes.css']").replaceWith(style);
  for (const [name, code] of [["mini-scenes", scenes], ["gift-storage", storage]]) {
    const script = doc.createElement("script");
    script.textContent = code.replace(/<\/script/gi, "<\\/script");
    doc.querySelector("script[src='./" + name + ".js']").replaceWith(script);
  }
  return "<!doctype html>" + doc.documentElement.outerHTML;
}

function openGiftFile() {
  const bundle = JSON.parse(document.getElementById("gift-file-bundle").textContent);
  const urls = {};
  for (const [path, data] of Object.entries(bundle.art)) {
    const [header, base64] = data.split(",");
    const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    urls[path] = URL.createObjectURL(new Blob([bytes], {type: header.slice(5, -7)}));
  }
  window.offlineGiftAssets = urls;
  window.offlineGift = bundle.payload;
  const blank = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  const html = bundle.page.replace(/assets\/[\w/-]+\.(?:webp|jpg|jpeg|png)\b/g,
    path => urls[path] || blank);
  document.open();
  document.write(html);
  document.close();
}

async function createGiftFile(payload, artwork) {
  giftFileSource ||= giftFileRuntime().catch(error => {
    giftFileSource = null;
    throw error;
  });
  const page = await giftFileSource;
  const paths = new Set(artwork || page.match(/assets\/[\w/-]+\.(?:webp|jpg|jpeg|png)\b/g));
  if (!artwork) {
    for (let i = 1; i <= 3; i++) {
      paths.add("assets/gallery-art-" + i + ".webp");
      paths.add("assets/portrait-art-" + i + ".webp");
    }
  }
  const entries = Array.from(paths);
  const art = {};
  for (let start = 0; start < entries.length; start += 8) {
    await Promise.all(entries.slice(start, start + 8).map(async path => {
      art[path] = await giftFileLoadImage(path);
    }));
  }
  // The original player loads only embedded artwork when this file opens.
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src blob: data:; form-action \'none\'; base-uri \'none\'">' +
    '<title>DilSeCanvas gift</title><p>Opening your gift…</p><noscript>Open this file in a browser with JavaScript enabled to play your gift.</noscript>' +
    '<script type="application/json" id="gift-file-bundle">' + giftFileJSON({page, art, payload}) + '</script>' +
    '<script>setTimeout(' + openGiftFile.toString() + ',0);</script></html>';
}
