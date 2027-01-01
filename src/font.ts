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
const usesPlainFont = (lang: string) => /^(ja|ko|zh-(.*-)?(Hant|TW|HK|MO))\b/i.test(lang);
export const hintFont = (lang: string) => usesPlainFont(lang) ? plainFont(lang)
  : `${Object.keys(PARTS).map((name) => `"${name}"`).join(", ")}, ${plainFont(lang)}`;
export const isRightToLeft = (lang: string) => /^(ar|fa|he|ur)\b/i.test(lang);

/** The mascot needs no fonts. Most English captions only need the small Latin subset. */
export const neededFonts = (captions: { lang: string; text: string }[]): "none" | "latin" | "all" => {
  let latinOnly = false;
  for (const { lang, text } of captions) {
    if (!text || usesPlainFont(lang)) continue;
    if (/[^\u0000-\u00ff\u2013\u2014\u2018-\u201a\u201c-\u201e\u2026]/.test(text)) return "all";
    latinOnly = true;
  }
  return latinOnly ? "latin" : "none";
};

/** Steam draws in several windows, and each has its own fonts. Until they are ready, the plain font shows. */
export const loadHintFont = (doc: Document, needed: ReturnType<typeof neededFonts>) => {
  if (needed === "none") return;
  const Face = (doc.defaultView as (Window & typeof globalThis) | null)?.FontFace;
  if (!Face) return;
  const present = new Set(Array.from(doc.fonts as unknown as Iterable<FontFace>, (face) => face.family.replace(/"/g, "")));
  for (const [name, base64] of Object.entries(PARTS)) {
    if (present.has(name) || (needed === "latin" && name !== "Skydeck Latin")) continue;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const face = new Face(name, bytes);
    doc.fonts.add(face);
    face.load().catch((e) => console.error("[Skydeck]", e));
  }
};
