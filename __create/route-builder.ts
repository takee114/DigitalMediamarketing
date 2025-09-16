import { Hono } from 'hono';
import type { Handler } from 'hono/types';
import { readdir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import updatedFetch from '../src/__create/fetch';

const API_BASENAME = '/api';
const api = new Hono();

// Get current directory
const __dirname = join(fileURLToPath(new URL('.', import.meta.url)), '../src/app/api');
if (globalThis.fetch) {
  globalThis.fetch = updatedFetch;
}

// Recursively find all route.js files
async function findRouteFiles(dir: string): Promise<string[]> {
  const files = await readdir(dir);
  let routes: string[] = [];

  for (const file of files) {
    try {
      const filePath = join(dir, file);
      const statResult = await stat(filePath);

      if (statResult.isDirectory()) {
        routes = routes.concat(await findRouteFiles(filePath));
      } else if (file === 'route.js') {
        // Handle root route.js specially
        if (filePath === join(__dirname, 'route.js')) {
          routes.unshift(filePath); // Add to beginning of array
        } else {
          routes.push(filePath);
        }
      }
    } catch (error) {
      console.error(`Error reading file ${file}:`, error);
    }
  }

  return routes;
}

// Helper function to transform file path to Hono route path
function getHonoPath(routeFile: string): { name: string; pattern: string }[] {
  // Use path.relative to produce a consistent relative path regardless of OS
  const relativePath = relative(__dirname, routeFile);
  // Split on both posix and windows separators to be safe
  const parts = relativePath.split(/[/\\\\]/).filter(Boolean);
  const routeParts = parts.slice(0, -1); // Remove 'route.js'
  if (routeParts.length === 0) {
    return [{ name: 'root', pattern: '' }];
  }
  const transformedParts = routeParts.map((segment) => {
    const match = segment.match(/^\[(\.{3})?([^\]]+)\]$/);
    if (match) {
      const [_, dots, param] = match;
      return dots === '...'
        ? { name: param, pattern: `:${param}{.+}` }
        : { name: param, pattern: `:${param}` };
    }
    return { name: segment, pattern: segment };
  });
  return transformedParts;
}

// Import and register all routes
async function registerRoutes() {
  // We'll build a list of route entries. Each entry is either a disk file path
  // (type: 'file', path) or a bundled module from import.meta.glob (type: 'module', key, mod).
  let routeEntries: Array<{ type: 'file'; path: string } | { type: 'module'; key: string; loader?: () => Promise<any>; mod?: any }> = [];
  try {
    const files = (await findRouteFiles(__dirname)).slice().sort((a, b) => b.length - a.length);
    routeEntries = files.map((p) => ({ type: 'file' as const, path: p }));
  } catch (error: any) {
    console.error('Error finding route files on disk, falling back to glob:', error?.message || error);
    // Use non-eager glob to avoid eagerly evaluating modules that may
    // import source-only files during the build. We'll load each module
    // lazily and catch/skip any failures.
    const modules = import.meta.glob('../src/app/api/**/route.js') as Record<string, () => Promise<any>>;
    routeEntries = Object.keys(modules).map((k) => ({ type: 'module' as const, key: k, loader: modules[k] }));
  }

  // Clear existing routes
  api.routes = [];

  for (const entry of routeEntries) {
    let routeFile: string | undefined;
    try {
      let route: any;

      if (entry.type === 'module') {
        routeFile = entry.key; // e.g. '../src/app/api/auth/expo-web-success/route.js'
        try {
          // loader returns the module namespace
          route = await (entry as any).loader();
        } catch (err) {
          console.error(`Error loading bundled module ${routeFile}:`, err);
          continue; // skip this module
        }
      } else {
        routeFile = entry.path;
        const importSpec = `${pathToFileURL(routeFile).href}?update=${Date.now()}`;
        route = await import(/* @vite-ignore */ importSpec);
      }

      const methods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'];
      for (const method of methods) {
        try {
          if (route[method]) {
            let parts;
            if (entry.type === 'module') {
              // derive parts from the glob key
              const rel = (routeFile as string).replace('../src/app/api', '');
              const segs = rel.split(/[/\\]/).filter(Boolean);
              parts = segs.slice(0, -1).map((segment) => {
                const match = segment.match(/^\[(\.{3})?([^\]]+)\]$/);
                if (match) {
                  const dots = match[1];
                  const param = match[2];
                  return dots === '...'
                    ? { name: param, pattern: `:${param}{.+}` }
                    : { name: param, pattern: `:${param}` };
                }
                return { name: segment, pattern: segment };
              });
            } else {
              parts = getHonoPath(routeFile as string);
            }
            const honoPath = `/${parts.map(({ pattern }) => pattern).join('/')}`;
            const handler: Handler = async (c) => {
              const params = c.req.param();
              if (import.meta.env.DEV && entry.type === 'file') {
                const updatedImportSpec = `${pathToFileURL(routeFile as string).href}?update=${Date.now()}`;
                const updatedRoute = await import(/* @vite-ignore */ updatedImportSpec);
                return await updatedRoute[method](c.req.raw, { params });
              }
              return await route[method](c.req.raw, { params });
            };
            const methodLowercase = method.toLowerCase();
            switch (methodLowercase) {
              case 'get':
                api.get(honoPath, handler);
                break;
              case 'post':
                api.post(honoPath, handler);
                break;
              case 'put':
                api.put(honoPath, handler);
                break;
              case 'delete':
                api.delete(honoPath, handler);
                break;
              case 'patch':
                api.patch(honoPath, handler);
                break;
              default:
                console.warn(`Unsupported method: ${method}`);
                break;
            }
          }
        } catch (error) {
          console.error(`Error registering route ${routeFile} for method ${method}:`, error);
        }
      }
    } catch (error) {
      console.error(`Error importing route file ${routeFile}:`, error);
    }
  }
}

// Expose an initialization function to register routes (avoids top-level await)
export async function initRoutes() {
  await registerRoutes();

  // Hot reload routes in development
  if (import.meta.env.DEV) {
    import.meta.glob('../src/app/api/**/route.js', {
      eager: true,
    });
    if (import.meta.hot) {
      import.meta.hot.accept((newSelf) => {
        registerRoutes().catch((err) => {
          console.error('Error reloading routes:', err);
        });
      });
    }
  }
}

export { api, API_BASENAME };
