# Agenda para barbearia

Agendamento online com três visões: o **cliente** escolhe serviço, barbeiro e horário; o **barbeiro** vê o dia; o **dono** administra serviços, equipe e horários. A barbearia "Pente Fino" e todos os nomes são inventados.

![Tela do cliente](docs/cliente.png)

| Escolha do horário | No celular |
| --- | --- |
| ![Pente de horários](docs/horarios.png) | <img src="docs/celular.png" alt="Versão de celular" width="260"> |

| Agenda do dia | Administração |
| --- | --- |
| ![Agenda do barbeiro](docs/painel.png) | ![Painel do dono](docs/dono.png) |

## O que faz

- Horários de hora em hora, das 9h às 18h (o dono muda no painel).
- Aviso automático no WhatsApp da barbearia quando um cliente marca (opcional, pela API da Meta).
- Vários serviços no mesmo horário, somando duração e preço.
- "Quem estiver livre": escolhe o barbeiro com menos clientes no dia.
- O cliente vê, remarca e cancela por um link próprio, sem criar conta.
- Barbeiro: atendido, falta, encaixe, bloqueio de horário e lembrete pelo WhatsApp (abre a mensagem pronta; quem envia é a pessoa).
- Dono: serviços e preços, barbeiros, horário de funcionamento e resumo do mês.

## Como rodar

Precisa do [Node.js](https://nodejs.org) 24 ou mais novo.

```bash
npm install
cp .env.example .env   # defina SENHA_DO_DONO
npm run demo           # opcional: clientes de mentira para ver a agenda cheia
npm start
```

Abra `http://localhost:3000`. O painel fica em `/painel`, usuário `dono`.

```bash
npm test
```

## Como está organizado

| Arquivo | Papel |
| --- | --- |
| `src/regras.js` | Regras de horário, sem banco |
| `src/agenda.js` | Marcar, cancelar, remarcar, bloquear |
| `src/db.js` | Tabelas (SQLite, que já vem no Node) |
| `src/app.js` | Rotas, login e permissões |
| `src/aviso.js` | Aviso no WhatsApp |
| `public/` | Telas em HTML, CSS e JavaScript puro |
| `test/` | Testes das regras e da segurança |

Única dependência: Express.

## Segurança

- Preço, duração, horário livre e permissão são decididos no servidor.
- Gravação em transação: duas pessoas não conseguem o mesmo horário.
- Senhas com scrypt; sessão em cookie `HttpOnly` e `SameSite=Strict`; não existe senha padrão.
- Cada barbeiro só acessa a própria agenda.
- Limite de tentativas no login, na marcação e na consulta.

## Limites conhecidos

- O telefone não é confirmado por código. Há um limite de 2 horários futuros por número, mas alguém pode inventar números. Confirmar por SMS ou WhatsApp exige um serviço pago.
- O aviso automático exige conta na plataforma WhatsApp Business da Meta, modelo de mensagem aprovado e pode ser cobrado. Foi testado com respostas simuladas, não com envio real. Não avisa remarcação nem cancelamento.
- Sem pagamento online.
- Atende uma barbearia por instalação.
- Os limites de tentativas ficam na memória e zeram quando o servidor reinicia.
- Para publicar na internet é preciso uma hospedagem com disco permanente (o banco é um arquivo), HTTPS, `NODE_ENV=production` e, atrás de proxy, `ATRAS_DE_PROXY=1`.
- Nome e telefone são dados pessoais (LGPD): antes de usar de verdade, defina por quanto tempo guardar e como apagar.

## Direitos

Todos os direitos reservados. O código está visível para avaliação; não há licença para copiar ou vender.
