import { once } from 'node:events';
import { createServer } from 'node:http';
import {
  checkGoogleRelease,
  loadGoogleReleaseEnvironment,
} from './check-google-release-readiness.mjs';

// Public SHA-256 audience fingerprint from the verified API configuration.
// Keep the fixture independent of the POS client ID so a mismatch fails CI.
const readiness = {
  data: {
    googleKnownIdentity: {
      enabled: true,
      blockers: [],
      audienceFingerprints: {
        web: ['63118bac91b42ffbf5212bd468e7c166258ba0e6d5144bc0c6985f8e3efcdb4a'],
        android: [],
      },
    },
  },
};

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/api/v1/readiness') {
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(readiness));
  } else {
    response.writeHead(404).end();
  }
});

server.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const localOrigin = 'http://127.0.0.1:' + server.address().port;
  const result = await checkGoogleRelease(
    loadGoogleReleaseEnvironment(),
    { required: true, probeApi: true },
    (target, options) => {
      const url = new URL(target);
      return fetch(localOrigin + url.pathname + url.search, options);
    }
  );
  if (result.blockers.length) throw new Error(result.blockers.join(', '));
  console.log('Google readiness passed against the local test API');
} finally {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
}
