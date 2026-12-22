import { criarApp } from './app.js';
import { criarAviso } from './aviso.js';
import { abrirBanco } from './db.js';
import { loja } from './loja.js';

const producao = process.env.NODE_ENV === 'production';
const porta = Number(process.env.PORT) || 3000;
const db = abrirBanco(process.env.BANCO || 'dados/agenda.db', { senhaDoDono: process.env.SENHA_DO_DONO });
const aviso = criarAviso({
  token: process.env.WHATSAPP_TOKEN,
  telefoneId: process.env.WHATSAPP_TELEFONE_ID,
  modelo: process.env.WHATSAPP_MODELO,
  destino: process.env.WHATSAPP_DA_BARBEARIA,
});
console.log(aviso ? 'Aviso no WhatsApp ligado.' : 'Aviso no WhatsApp desligado (faltam chaves no .env).');
const app = criarApp({ db, producao, loja, aviso });
if (process.env.ATRAS_DE_PROXY === '1') app.set('trust proxy', 1); // para o limite por IP funcionar na hospedagem

// Fora de produção, só aceita conexões deste computador.
app.listen(porta, producao ? '0.0.0.0' : '127.0.0.1', () => console.log(`Agenda no ar em http://localhost:${porta}`));
