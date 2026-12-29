import { readFileSync, readdirSync } from "node:fs";

export const projectUrl = new URL("../claude-design/project/", import.meta.url);
export const readProject = (path) => readFileSync(new URL(path, projectUrl), "utf8");

/** Use the exported stylesheet so the browser resolves font paths just as it does for a consumer. */
export async function loadPreview(page, name) {
  await page.goto(new URL(`components/${name}/preview.html`, projectUrl).href);
  await page.addStyleTag({ url: import.meta.resolve("@hotgap/design-system/styles.css") });
  await page.evaluate(() => document.fonts.ready);
}

export const tokenFile = JSON.parse(readProject("tokens.json"));
export const tokens = Object.values(tokenFile).flatMap((family) => family.tokens ?? []);
export const tokenNames = [
  ...tokens.map(({ name }) => `--${name}`),
  ...Object.keys(tokenFile.type.families).map((name) => `--font-${name}`),
];
export const tokenValue = (name) => {
  const token = tokens.find((candidate) => candidate.name === name);
  const value = token.value.light ?? token.value;
  return value.startsWith("{") ? tokenValue(value.slice(1, -1)) : value;
};

export const components = readProject("components/bundle.css");
/** The two patterns defined on .bm-root, because a token can't hold a gradient. */
export const rootPatterns = [...components.matchAll(/^\s+(--bm-pattern-[\w-]+):/gm)].map(([, name]) => name);

export const folders = readdirSync(new URL("components/", projectUrl), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
export const classesIn = (html) => [...html.matchAll(/class="([^"]+)"/g)].flatMap(([, names]) => names.split(/\s+/));
