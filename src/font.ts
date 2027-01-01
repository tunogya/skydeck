import chinese from "@fontsource/smiley-sans/files/smiley-sans-chinese-simplified-400-italic.woff2";
import extra from "@fontsource/smiley-sans/files/smiley-sans-extra-400-italic.woff2";
import latin from "@fontsource/smiley-sans/files/smiley-sans-latin-400-italic.woff2";

// Smiley Sans (得意黑), for the sliding hint. It comes in three parts; the browser asks them in this order.
const PARTS = { "Skydeck Latin": latin, "Skydeck Chinese": chinese, "Skydeck Extra": extra };

// Without a name SteamOS may pick the Korean variant, which draws some Chinese characters differently.
export const PLAIN_FONT = '"Noto Sans CJK SC", "Noto Sans SC", sans-serif';
export const HINT_FONT = `${Object.keys(PARTS).map((name) => `"${name}"`).join(", ")}, ${PLAIN_FONT}`;

/** Steam draws in several windows, and each has its own fonts. Until they are ready, the plain font shows. */
export const loadHintFont = (doc: Document) => {
  const Face = (doc.defaultView as (Window & typeof globalThis) | null)?.FontFace;
  const present = new Set(Array.from(doc.fonts as unknown as Iterable<FontFace>, (face) => face.family.replace(/"/g, "")));
  if (!Face) return;
  for (const [name, base64] of Object.entries(PARTS)) {
    if (present.has(name)) continue;
    const face = new Face(name, Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    doc.fonts.add(face);
    face.load().catch((e) => console.error("[Skydeck]", e));
  }
};
