// Lets plain `node` run the TypeScript in this repo: resolves the "@/..." alias and extensionless imports.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, next) {
    let url;
    if (specifier.startsWith("@/")) url = new URL(specifier.slice(2), src);
    else if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) url = new URL(specifier, context.parentURL);
    if (url && !/\.[a-z]+$/.test(url.pathname)) {
      const path = fileURLToPath(url);
      for (const tail of [".ts", "/index.ts"]) if (existsSync(path + tail)) return next(pathToFileURL(path + tail).href, context);
    }
    return next(url ? url.href : specifier, context);
  },
});
