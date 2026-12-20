// Writes index.html, one file with everything in it. Run by `npm run build` in design/system.
import { readFileSync, writeFileSync } from "node:fs";
import { page } from "./profile.mjs";

const sheet = new URL("../system/benefits-meter.css", import.meta.url);
/** The fonts go inside, so the file still looks right when it is sent to someone. */
const withFonts = readFileSync(sheet, "utf8").replace(/url\("([^"]+\.woff2)"\)/g, (_, path) => {
  const font = readFileSync(new URL(path, sheet)).toString("base64");
  return `url(data:font/woff2;base64,${font})`;
});
const own = readFileSync(new URL("profile.css", import.meta.url), "utf8");
writeFileSync(new URL("index.html", import.meta.url), page(`${withFonts}\n${own}`));
