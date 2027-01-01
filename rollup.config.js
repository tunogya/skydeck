import { readFileSync } from "fs";
import deckyPlugin from "@decky/rollup";

/** Fonts become part of the code, as base64, so that nothing has to be fetched while a game runs. */
const inlineFonts = {
  name: "inline-fonts",
  load(id) {
    return id.endsWith(".woff2") ? `export default ${JSON.stringify(readFileSync(id, "base64"))};` : null;
  },
};

export default deckyPlugin({ plugins: [inlineFonts] });
