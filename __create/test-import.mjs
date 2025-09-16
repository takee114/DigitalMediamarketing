import { join } from "node:path";
import { pathToFileURL } from "node:url";
const filePath = join(
  process.cwd(),
  "src",
  "app",
  "api",
  "auth",
  "expo-web-success",
  "route.js"
);
const file = pathToFileURL(filePath).href;
(async () => {
  try {
    console.log("Importing", file);
    const mod = await import(file);
    console.log("Imported keys:", Object.keys(mod));
    console.log("Has default export:", "default" in mod);
  } catch (err) {
    console.error("Import failed:", err);
  }
})();
