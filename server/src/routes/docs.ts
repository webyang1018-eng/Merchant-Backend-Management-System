import express, { Router } from 'express';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function swaggerAssetDir(): string {
  // swagger-ui-dist ships a plain folder of static assets.
  const entry = require.resolve('swagger-ui-dist/package.json') as string;
  return entry.replace(/package\.json$/, '');
}

/**
 * Serves a self-hosted Swagger UI at /docs backed by /openapi.json — no CDN
 * needed, so the docs work offline and inside the sandbox.
 */
export function docsRouter(): Router {
  const router = Router();
  const assets = swaggerAssetDir();

  router.use('/', express.static(assets, { index: false }));
  router.get('/', (_req, res) => {
    res.type('html').send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Mercato Merchant API — Reference</title>
    <link rel="stylesheet" href="/docs/swagger-ui.css" />
    <style>
      body { margin: 0; background: #f6f7f9; }
      .topbar { display: none; }
    </style>
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="/docs/swagger-ui-bundle.js"></script>
    <script src="/docs/swagger-ui-standalone-preset.js"></script>
    <script>
      window.ui = SwaggerUIBundle({
        url: '/openapi.json',
        dom_id: '#swagger-ui',
        deepLinking: true,
        presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
        layout: 'BaseLayout',
      });
    </script>
  </body>
</html>`);
  });

  return router;
}
