import * as http from 'node:http';
import * as path from 'node:path';
import { WindowsPrintAgent } from './print-agent';

const PORT = Number.parseInt(process.env.PRINT_AGENT_PORT ?? '4310', 10);
const STORE_PATH = path.resolve(process.cwd(), '.data', 'print-agent-queue.json');

const agent = new WindowsPrintAgent({ storePath: STORE_PATH });

const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200);
    res.end(
      JSON.stringify({
        ok: true,
        service: 'mesa-norte-windows-print-agent',
        platform: process.platform,
        printersCount: agent.listPrinters().length,
        queuedJobs: agent.listJobs().length,
      }),
    );
    return;
  }

  res.writeHead(404);
  res.end(JSON.stringify({ error: 'Ruta no encontrada en agente local.' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Mesa Norte Agente de Impresión Windows escuchando en http://127.0.0.1:${PORT}`);
});
