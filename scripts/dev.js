// Usado pelo painel de pré-visualização: roda o servidor na pasta do projeto, na porta 3100.
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
process.env.PORT = '3100';
await import('../src/server.js');
