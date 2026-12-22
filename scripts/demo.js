// Preenche o banco com barbeiros e clientes de mentira, para demonstrar o sistema.
import { criarAgenda } from '../src/agenda.js';
import { abrirBanco } from '../src/db.js';
import { somarDias, diaDaSemana } from '../src/regras.js';
import { gerarHashSenha, segredoAleatorio } from '../src/seguranca.js';

const db = abrirBanco(process.env.BANCO || 'dados/agenda.db', { senhaDoDono: process.env.SENHA_DO_DONO });
if (db.prepare('SELECT COUNT(*) AS n FROM agendamentos').get().n > 0) {
  console.log('O banco já tem agendamentos; nada foi alterado.');
  process.exit(0);
}
const novo = db.prepare("INSERT INTO barbeiros (nome, login, senha_hash, papel) VALUES (?,?,?,'barbeiro')");
for (const nome of ['Caio', 'Bento']) novo.run(nome, nome.toLowerCase(), gerarHashSenha(segredoAleatorio()));

const agenda = criarAgenda(db);
let dia = agenda.agora().data;
if (diaDaSemana(dia) === 0) dia = somarDias(dia, 1);
const clientes = ['André Lima', 'Marcos Paulo', 'João Vitor', 'Heitor Sales', 'Davi Rocha', 'Luan Freitas'];
const pedidos = [[9 * 60, [1]], [9 * 60 + 45, [6]], [11 * 60, [4, 5]], [14 * 60, [1, 4]], [15 * 60 + 30, [3]], [16 * 60 + 30, [7]]];
pedidos.forEach(([inicio, servicos], i) => {
  agenda.marcar({ servicos, barbeiro: 1, data: dia, inicio, nome: clientes[i], telefone: '' }, 'equipe');
});
agenda.bloquear({ barbeiroId: 1, data: dia, inicio: 17 * 60 + 30, fim: 18 * 60, motivo: 'Buscar material' });
console.log(`Dados de demonstração criados em ${dia}. Os barbeiros Caio e Bento recebem senha nova pelo painel do dono.`);
