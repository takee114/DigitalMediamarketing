import cleanStack from "clean-stack";
import React from "react";
import { renderToString } from "react-dom/server";
import { serializeError } from "serialize-error";

function serializeClean(err) {
  // if we want to clean this more, maybe we should look at the file where it
  // is imported and above.
  err.stack = cleanStack(err.stack, {
    pathFilter: (path) => {
      // Filter out paths that are not relevant to the error
      return (
        !path.includes("node_modules") &&
        !path.includes("dist") &&
        !path.includes("__create")
      );
    },
  });

  return serializeError(err);
}
const getHTMLOrError = (component) => {
  try {
    const html = renderToString(React.createElement(component, {}));
    return { html, error: null };
  } catch (error) {
    return { html: null, error: serializeClean(error) };
  }
};
export async function GET(request) {
  // Use a bundled lookup of all page components so we don't attempt
  // to dynamically import source files at runtime. This lets the
  // server use modules Vite included in the bundle instead of
  // referencing filesystem paths like '/vercel/path0/...'.
  const pageModules = import.meta.glob("../../../**/page.jsx", { eager: true });

  // Build a minimal routes array from the bundled page modules so we
  // don't import the source-only `routes` module at runtime.
  const routes = Object.keys(pageModules).map((k) => {
    // k is like '../../../about/page.jsx' relative to this file
    const rel = k.replace(/^\.\.\/\.\.\//, ""); // 'about/page.jsx' or 'page.jsx'
    const file = `./${rel}`; // './about/page.jsx'
    // derive path
    const withoutPage = rel
      .replace(/\\/g, "/")
      .replace(/\/page\.jsx$/i, "")
      .replace(/page\.jsx$/i, "");
    const segments = withoutPage.split("/").filter(Boolean);
    const path =
      segments.length === 0
        ? "/"
        : "/" +
          segments
            .map((segment) => {
              if (segment.startsWith("[") && segment.endsWith("]")) {
                const param = segment.slice(1, -1);
                if (param.startsWith("...")) return "*";
                if (param.startsWith("[") && param.endsWith("]"))
                  return `:${param.slice(1, -1)}?`;
                return `:${param}`;
              }
              return segment;
            })
            .join("/");
    return { file, path };
  });

  const results = await Promise.allSettled(
    routes.map(async (route) => {
      let component = null;
      try {
        const filePath = route.file.replace(/^\.\//, ""); // e.g. 'about/page.jsx'
        const key = Object.keys(pageModules).find((k) => k.endsWith(filePath));
        if (key) {
          component = pageModules[key].default;
        } else {
          console.debug(
            "Component not found in bundled modules for",
            route.file
          );
        }
      } catch (error) {
        console.debug("Error resolving component:", route.file, error);
      }
      if (!component) return null;
      return {
        route: route.file,
        path: route.path,
        ...getHTMLOrError(component),
      };
    })
  );
  const cleanedResults = results
    .filter((result) => result.status === "fulfilled")
    .map((result) => {
      if (result.status === "fulfilled") {
        return result.value;
      }
      return null;
    })
    .filter((result) => result !== null);
  return Response.json({ results: cleanedResults });
}
