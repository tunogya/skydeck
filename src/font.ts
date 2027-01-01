import chinese from "@fontsource/smiley-sans/files/smiley-sans-chinese-simplified-400-italic.woff2";
import extra from "@fontsource/smiley-sans/files/smiley-sans-extra-400-italic.woff2";
import cyrillic from "@fontsource/smiley-sans/files/smiley-sans-cyrillic-400-italic.woff2";
import greek from "@fontsource/smiley-sans/files/smiley-sans-greek-400-italic.woff2";
import latin from "@fontsource/smiley-sans/files/smiley-sans-latin-400-italic.woff2";

// Smiley Sans (得意黑), for the sliding hint. It comes in parts; the browser asks them in this order.
const PARTS = { "Skydeck Latin": latin, "Skydeck Chinese": chinese, "Skydeck Extra": extra, "Skydeck Cyrillic": cyrillic, "Skydeck Greek": greek };

// Chinese, Japanese and Korean write some characters differently, so each has a font of its own.
// Without a name SteamOS may pick the Korean one for all of them.
const noto = (kind: string) => `"Noto Sans CJK ${kind}", "Noto Sans ${kind}", sans-serif`;
/** An answer without a language code is taken for Simplified Chinese, like our own texts. */
export const plainFont = (lang: string) => noto(
  /^ja\b/i.test(lang) ? "JP" : /^ko\b/i.test(lang) ? "KR"
    : /^zh-(.*-)?(HK|MO)\b/i.test(lang) ? "HK" : /^zh-(Hant|TW)\b/i.test(lang) ? "TC" : "SC");
/** Smiley Sans has every letter of the Latin, Cyrillic and Greek alphabets and of Simplified Chinese. Languages
 * it has only in part keep to the plain font, so that one sentence never mixes the two. */
export const hintFont = (lang: string) => /^(ja|ko|zh-(.*-)?(Hant|TW|HK|MO))\b/i.test(lang) ? plainFont(lang)
  : `${Object.keys(PARTS).map((name) => `"${name}"`).join(", ")}, ${plainFont(lang)}`;
export const isRightToLeft = (lang: string) => /^(ar|fa|he|ur)\b/i.test(lang);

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
