// Rotas HTTP. Aqui só se confere quem está pedindo; as regras ficam em agenda.js.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { criarAgenda } from './agenda.js';
import { transacao } from './db.js';
import { conferirSenha, criarLimite, gerarHashSenha, hashDeCodigo, segredoAleatorio } from './seguranca.js';
import { DIAS_A_FRENTE, ErroDeRegra, exigir, limparNome, somarDias } from './regras.js';

const PUBLICO = fileURLToPath(new URL('../public', import.meta.url));
const SESSAO_MS = 12 * 60 * 60 * 1000;
const HASH_FALSO = gerarHashSenha(segredoAleatorio());

export function criarApp({ db, relogio = () => new Date(), producao = false, loja, aviso = null }) {
  const agenda = criarAgenda(db, relogio);
  const app = express();
  app.disable('x-powered-by');

  const limiteLogin = criarLimite({ maximo: 8, janelaMs: 10 * 60_000 });
  const limiteMarcar = criarLimite({ maximo: 15, janelaMs: 60 * 60_000 });
  const limiteCodigo = criarLimite({ maximo: 100, janelaMs: 10 * 60_000 });

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (req.path.startsWith('/api/')) {
      res.set('Cache-Control', 'no-store');
      // Outro site não consegue mandar JSON nem forjar o Origin em nome do usuário (CSRF).
      if (req.method !== 'GET') {
        const origem = req.get('origin');
        if (!req.get('content-type')?.startsWith('application/json') || (origem && URL.parse(origem)?.host !== req.get('host'))) {
          return res.status(403).json({ erro: 'Pedido recusado.' });
        }
      }
    }
    next();
  });
  app.use(express.json({ limit: '10kb' }));
  app.use((req, res, next) => { req.body ??= {}; next(); });
  app.use(express.static(PUBLICO, { extensions: ['html'] }));

  /** Os dados vêm do banco, já conferidos. Não espera a Meta responder para atender o cliente. */
  function avisar(evento, codigo) {
    if (!aviso) return;
    const r = agenda.verReserva(codigo);
    const [, mes, dia] = r.data.split('-');
    const hh = String(Math.floor(r.inicio / 60)).padStart(2, '0');
    const mm = String(r.inicio % 60).padStart(2, '0');
    aviso({ evento, cliente: r.cliente, servicos: r.servicos, barbeiro: r.barbeiro, quando: `${dia}/${mes} às ${hh}:${mm}` });
  }

  // ---------- Público ----------
  app.get('/api/loja', (req, res) => {
    res.json({
      ...loja,
      hoje: agenda.agora().data,
      ultimoDia: somarDias(agenda.agora().data, DIAS_A_FRENTE),
      servicos: db.prepare('SELECT id, categoria, nome, descricao, duracao, preco FROM servicos WHERE ativo = 1 ORDER BY id').all(),
      barbeiros: db.prepare('SELECT id, nome FROM barbeiros WHERE ativo = 1 AND atende = 1 ORDER BY id').all(),
      expediente: db.prepare('SELECT * FROM expediente ORDER BY dia').all(),
    });
  });

  app.get('/api/horarios', (req, res) => {
    const ids = String(req.query.servicos ?? '').split(',').filter(Boolean);
    const { duracao } = agenda.somarServicos(ids);
    res.json(agenda.livres(String(req.query.data), duracao, req.query.barbeiro));
  });

  app.post('/api/agendamentos', (req, res) => {
    limiteMarcar(req.ip);
    const marcado = agenda.marcar(req.body);
    avisar('Novo horário', marcado.codigo);
    res.status(201).json(marcado);
  });

  // O código vai no corpo, não no endereço, para não ficar gravado em registros de acesso.
  const reserva = express.Router();
  reserva.use((req, res, next) => { limiteCodigo(req.ip); next(); });
  reserva.post('/ver', (req, res) => res.json(agenda.verReserva(req.body.codigo)));
  reserva.post('/cancelar', (req, res) => {
    agenda.cancelarReserva(req.body.codigo);
    avisar('Horário cancelado', req.body.codigo);
    res.json({ ok: true });
  });
  reserva.post('/horarios', (req, res) => res.json(agenda.horariosParaRemarcar(req.body.codigo, req.body.data)));
  reserva.post('/remarcar', (req, res) => {
    agenda.remarcar(req.body.codigo, req.body.data, req.body.inicio);
    avisar('Horário remarcado', req.body.codigo);
    res.json({ ok: true });
  });
  app.use('/api/reserva', reserva);

  // ---------- Login ----------
  const lerCookie = (req) => /(?:^|;\s*)sessao=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  const cookie = (valor, segundos) =>
    `sessao=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${segundos}${producao ? '; Secure' : ''}`;

  app.post('/api/equipe/entrar', (req, res) => {
    const login = String(req.body.login ?? '').trim().toLowerCase();
    limiteLogin(`${req.ip}`);
    const u = db.prepare('SELECT * FROM barbeiros WHERE login = ? AND ativo = 1').get(login);
    // Confere uma senha falsa quando o usuário não existe, para o tempo de resposta não entregar isso.
    const certa = conferirSenha(req.body.senha ?? '', u?.senha_hash ?? HASH_FALSO);
    exigir(u && certa, 'Usuário ou senha incorretos.', 401);
    const token = segredoAleatorio(32);
    db.prepare('DELETE FROM sessoes WHERE expira < ?').run(Date.now());
    db.prepare('INSERT INTO sessoes VALUES (?,?,?)').run(hashDeCodigo(token), u.id, Date.now() + SESSAO_MS);
    res.set('Set-Cookie', cookie(token, SESSAO_MS / 1000)).json({ ok: true });
  });

  function exigirEquipe(req, res, next) {
    const token = lerCookie(req);
    req.usuario = token && db.prepare(`
      SELECT b.id, b.nome, b.papel FROM sessoes s JOIN barbeiros b ON b.id = s.barbeiro_id
       WHERE s.token_hash = ? AND s.expira > ? AND b.ativo = 1
    `).get(hashDeCodigo(token), Date.now());
    exigir(req.usuario, 'Entre para continuar.', 401);
    next();
  }

  // ---------- Barbeiro ----------
  const equipe = express.Router();
  equipe.use(exigirEquipe);

  /** O dono vê qualquer agenda; o barbeiro, só a própria, não importa o que o navegador mande. */
  const agendaDe = (req, pedido) => (req.usuario.papel === 'dono' && pedido ? Number(pedido) : req.usuario.id);

  equipe.get('/eu', (req, res) => {
    res.json({
      ...req.usuario,
      hoje: agenda.agora().data,
      minuto: agenda.agora().minuto,
      loja: loja.nome,
      barbeiros: req.usuario.papel === 'dono'
        ? db.prepare('SELECT id, nome FROM barbeiros WHERE ativo = 1 AND atende = 1 ORDER BY id').all()
        : [{ id: req.usuario.id, nome: req.usuario.nome }],
      servicos: db.prepare('SELECT id, nome, duracao, preco FROM servicos WHERE ativo = 1 ORDER BY id').all(),
    });
  });
  equipe.get('/agenda', (req, res) => res.json(agenda.diaDoBarbeiro(agendaDe(req, req.query.barbeiro), String(req.query.data))));
  equipe.post('/status', (req, res) => { agenda.mudarStatus(req.body.id, req.body.status, req.usuario); res.json({ ok: true }); });
  equipe.post('/encaixe', (req, res) => {
    const { codigo, ...r } = agenda.marcar({ ...req.body, barbeiro: agendaDe(req, req.body.barbeiro) }, 'equipe');
    res.status(201).json(r);
  });
  equipe.post('/bloqueios', (req, res) => {
    agenda.bloquear({ ...req.body, barbeiroId: agendaDe(req, req.body.barbeiro) });
    res.status(201).json({ ok: true });
  });
  equipe.delete('/bloqueios/:id', (req, res) => {
    const b = db.prepare('SELECT * FROM bloqueios WHERE id = ?').get(Number(req.params.id));
    exigir(b && (req.usuario.papel === 'dono' || b.barbeiro_id === req.usuario.id), 'Bloqueio não encontrado.', 404);
    db.prepare('DELETE FROM bloqueios WHERE id = ?').run(b.id);
    res.json({ ok: true });
  });
  equipe.post('/senha', (req, res) => {
    limiteLogin(`senha:${req.usuario.id}`);
    const u = db.prepare('SELECT senha_hash FROM barbeiros WHERE id = ?').get(req.usuario.id);
    exigir(conferirSenha(req.body.atual ?? '', u.senha_hash), 'A senha atual não confere.');
    const nova = String(req.body.nova ?? '');
    exigir(nova.length >= 8, 'A senha nova precisa de pelo menos 8 caracteres.');
    db.prepare('UPDATE barbeiros SET senha_hash = ? WHERE id = ?').run(gerarHashSenha(nova), req.usuario.id);
    db.prepare('DELETE FROM sessoes WHERE barbeiro_id = ? AND token_hash <> ?').run(req.usuario.id, hashDeCodigo(lerCookie(req)));
    res.json({ ok: true });
  });
  equipe.post('/sair', (req, res) => {
    db.prepare('DELETE FROM sessoes WHERE token_hash = ?').run(hashDeCodigo(lerCookie(req)));
    res.set('Set-Cookie', cookie('', 0)).json({ ok: true });
  });
  app.use('/api/equipe', equipe);

  // ---------- Dono ----------
  const dono = express.Router();
  dono.use(exigirEquipe, (req, res, next) => {
    exigir(req.usuario.papel === 'dono', 'Só o dono pode fazer isso.', 403);
    next();
  });

  const inteiro = (v, min, max, mensagem) => {
    const n = Number(v);
    exigir(Number.isInteger(n) && n >= min && n <= max, mensagem);
    return n;
  };
  const texto = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

  dono.get('/dados', (req, res) => {
    const mes = agenda.agora().data.slice(0, 7);
    res.json({
      servicos: db.prepare('SELECT * FROM servicos ORDER BY ativo DESC, id').all(),
      barbeiros: db.prepare('SELECT id, nome, login, papel, atende, ativo FROM barbeiros ORDER BY ativo DESC, id').all(),
      expediente: db.prepare('SELECT * FROM expediente ORDER BY dia').all(),
      mes: db.prepare(`
        SELECT COUNT(*) AS atendimentos, COALESCE(SUM(preco), 0) AS total,
               (SELECT COUNT(*) FROM agendamentos WHERE status = 'faltou' AND data LIKE ? ) AS faltas
          FROM agendamentos WHERE status = 'atendido' AND data LIKE ?
      `).get(`${mes}%`, `${mes}%`),
    });
  });

  dono.post('/servicos', (req, res) => {
    const b = req.body;
    const nome = texto(b.nome, 40);
    const categoria = texto(b.categoria, 30);
    exigir(nome && categoria, 'Preencha o nome e a categoria.');
    const valores = [
      categoria, nome, texto(b.descricao, 140),
      inteiro(b.duracao, 5, 480, 'A duração vai de 5 a 480 minutos.'),
      inteiro(b.preco, 0, 10_000_00, 'Preço inválido.'),
      b.ativo === false ? 0 : 1,
    ];
    if (b.id) {
      db.prepare('UPDATE servicos SET categoria=?, nome=?, descricao=?, duracao=?, preco=?, ativo=? WHERE id=?').run(...valores, Number(b.id));
    } else {
      db.prepare('INSERT INTO servicos (categoria, nome, descricao, duracao, preco, ativo) VALUES (?,?,?,?,?,?)').run(...valores);
    }
    res.json({ ok: true });
  });

  dono.post('/barbeiros', (req, res) => {
    const b = req.body;
    const nome = limparNome(b.nome);
    const login = texto(b.login, 30).toLowerCase();
    exigir(/^[a-z0-9._-]{3,30}$/.test(login), 'O usuário precisa de 3 ou mais letras ou números, sem espaço.');
    const senha = String(b.senha ?? '');
    exigir((b.id && !senha) || senha.length >= 8, 'A senha precisa de pelo menos 8 caracteres.');
    exigir(!db.prepare('SELECT 1 FROM barbeiros WHERE login = ? AND id <> ?').get(login, Number(b.id) || 0), 'Esse usuário já existe.', 409);
    const atende = b.atende === false ? 0 : 1;

    transacao(db, () => {
      if (!b.id) {
        db.prepare("INSERT INTO barbeiros (nome, login, senha_hash, papel, atende) VALUES (?,?,?,'barbeiro',?)")
          .run(nome, login, gerarHashSenha(senha), atende);
        return;
      }
      const atual = db.prepare('SELECT * FROM barbeiros WHERE id = ?').get(Number(b.id));
      exigir(atual, 'Barbeiro não encontrado.', 404);
      const ativo = atual.papel === 'dono' || b.ativo !== false ? 1 : 0;
      const marcados = db.prepare("SELECT COUNT(*) AS n FROM agendamentos WHERE barbeiro_id = ? AND status = 'agendado' AND data >= ?").get(atual.id, agenda.agora().data).n;
      exigir((ativo && atende) || !marcados, `Há ${marcados} horário(s) marcado(s) com esse barbeiro. Cancele ou atenda antes.`, 409);
      db.prepare('UPDATE barbeiros SET nome=?, login=?, atende=?, ativo=? WHERE id=?').run(nome, login, atende, ativo, atual.id);
      if (senha) db.prepare('UPDATE barbeiros SET senha_hash = ? WHERE id = ?').run(gerarHashSenha(senha), atual.id);
      if (senha || !ativo) db.prepare('DELETE FROM sessoes WHERE barbeiro_id = ? AND barbeiro_id <> ?').run(atual.id, req.usuario.id);
    });
    res.json({ ok: true });
  });

  dono.post('/expediente', (req, res) => {
    const dias = req.body.dias;
    exigir(Array.isArray(dias) && dias.length === 7, 'Envie os 7 dias.');
    const hora = (v) => inteiro(v, 0, 1440, 'Horário inválido.');
    transacao(db, () => {
      dias.forEach((d, i) => {
        let linha = [null, null, null, null];
        if (d.abre != null) {
          const abre = hora(d.abre);
          const fecha = hora(d.fecha);
          exigir(fecha > abre && abre % 15 === 0, 'O fechamento precisa ser depois da abertura.');
          let almoco = [null, null];
          if (d.almoco_inicio != null) {
            almoco = [hora(d.almoco_inicio), hora(d.almoco_fim)];
            exigir(almoco[0] >= abre && almoco[1] <= fecha && almoco[1] > almoco[0], 'O almoço precisa caber no expediente.');
          }
          linha = [abre, fecha, ...almoco];
        }
        db.prepare('UPDATE expediente SET abre=?, fecha=?, almoco_inicio=?, almoco_fim=? WHERE dia=?').run(...linha, i);
      });
    });
    res.json({ ok: true });
  });
  app.use('/api/dono', dono);

  app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));
  app.use((erro, req, res, next) => {
    if (erro instanceof ErroDeRegra) return res.status(erro.status).json({ erro: erro.message });
    if (erro.type === 'entity.parse.failed' || erro.type === 'entity.too.large') {
      return res.status(400).json({ erro: 'Pedido inválido.' });
    }
    console.error(erro);
    res.status(500).json({ erro: 'Algo deu errado aqui. Tente de novo.' }); // sem detalhes internos
  });
  return app;
}
