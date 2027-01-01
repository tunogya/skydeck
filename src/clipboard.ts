/** Copy text from the window that `near` is shown in; Steam draws its menus outside the window our code runs in. */
export const copyText = async (text: string, near: Element): Promise<boolean> => {
  const doc = near.ownerDocument;
  let copied = false;
  const onCopy = (e: ClipboardEvent) => {
    e.clipboardData?.setData("text/plain", text);
    e.preventDefault();
    e.stopImmediatePropagation();
    copied = !!e.clipboardData;
  };
  // Needs no selected text, so the menu keeps its focus.
  doc.addEventListener("copy", onCopy, true);
  try {
    copied = doc.execCommand("copy") && copied;
  } finally {
    doc.removeEventListener("copy", onCopy, true);
  }
  if (copied) return true;
  try {
    await doc.defaultView!.navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    console.error("[Skydeck]", e);
    return false;
  }
};
