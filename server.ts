import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import {fileURLToPath} from 'url';
import {handleCommunitySosRequest} from './server/communitySos.ts';
import {handleEmergencySheltersRequest} from './server/emergencyShelters.ts';
import {handleSosRequest} from './server/sos.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
async function startServer() {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok', service: 'CycloneSafe'});
  });
  app.all('/api/sos', handleSosRequest);
  app.all('/api/community-sos', handleCommunitySosRequest);
  app.post('/api/emergency-shelters', handleEmergencySheltersRequest);

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CycloneSafe server listening on http://localhost:${PORT}`);
  });
}

startServer();
