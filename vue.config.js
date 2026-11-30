
const config = require('./shell/vue.config');

// Excludes the following plugins if there's no .env file.
let defaultExcludes = 'rancher-components, harvester';

if (process.env.RANCHER_ENV === 'harvester') {
  defaultExcludes = defaultExcludes.replace(', harvester', '');
}
const excludes = process.env.EXCLUDES_PKG || defaultExcludes;

const a2uiRelay = process.env.A2UI_RELAY_URL || 'http://127.0.0.1:8787';
const a2uiRelayOrigin = (process.env.A2UI_ALLOWED_ORIGIN || 'https://127.0.0.1:8005').split(',')[0].trim();

module.exports = config(__dirname, {
  excludes: excludes.replace(/\s/g, '').split(','),
  // excludes: ['fleet', 'example']
  proxy:    {
    '/a2ui-relay': {
      target:       a2uiRelay,
      changeOrigin: true,
      pathRewrite:  { '^/a2ui-relay': '' },
      onProxyReq(proxyReq, req) {
        const origin = req.headers.origin;
        let sameOrigin = false;

        if (origin) {
          try {
            sameOrigin = new URL(origin).host === req.headers.host;
          } catch {
            sameOrigin = false;
          }
        }
        if (sameOrigin) {
          proxyReq.setHeader('origin', a2uiRelayOrigin);
        }
      },
      onError(err, _req, res) {
        if (!res.headersSent) {
          res.writeHead(502, { 'content-type': 'application/json' });
        }
        res.end(JSON.stringify({
          error: {
            kind:    'relay',
            message: `Could not reach the local A2UI relay at ${ a2uiRelay } (${ err.code || err.message }). Start it with: cd pkg/a2ui-demo/server && node relay.mjs`,
          },
        }));
      },
    },
  },
});
