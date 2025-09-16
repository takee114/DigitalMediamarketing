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
  let routeFiles: string[] = [];
  // Try filesystem discovery first. If the built server doesn't have a src/app/api
  // directory (common during SSR builds), fall back to Vite's import.meta.glob.
  try {
    routeFiles = (
      await findRouteFiles(__dirname)
    )
      .slice()
      .sort((a, b) => b.length - a.length);
  } catch (error: any) {
    console.error('Error finding route files on disk, falling back to glob:', error?.message || error);
    // Use import.meta.glob to load route modules that were bundled by Vite; eager to get the modules
    const modules = import.meta.glob('../src/app/api/**/route.js', { eager: true });
    // modules keys are relative import paths like '../src/app/api/foo/route.js'
    routeFiles = Object.keys(modules).map((k) => {
      // Convert the import key into an absolute-ish path for downstream logic
      // Use join on process.cwd to create a path that getHonoPath can interpret
      return join(process.cwd(), k.replace(/^\.\//, '').replace(/^\.\./, '').replace(/^[\\/]+/, ''));
    });
  }

  // Clear existing routes
  api.routes = [];

  for (const routeFile of routeFiles) {
    try {
  // Convert absolute file path to file:// URL so Vite can resolve it on all OSes
  const importSpec = `${pathToFileURL(routeFile).href}?update=${Date.now()}`;
  const route = await import(/* @vite-ignore */ importSpec);

      const methods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'];
      for (const method of methods) {
        try {
          if (route[method]) {
            const parts = getHonoPath(routeFile);
            const honoPath = `/${parts.map(({ pattern }) => pattern).join('/')}`;
            const handler: Handler = async (c) => {
              const params = c.req.param();
              if (import.meta.env.DEV) {
                const updatedImportSpec = `${pathToFileURL(routeFile).href}?update=${Date.now()}`;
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
