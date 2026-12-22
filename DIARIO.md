# Diário

## Estado (22/12/2026)
Versão completa pronta: cliente, barbeiro e dono. Aviso no WhatsApp pronto, desligado sem chaves. Testes passando. Não está no ar.

## Decisões
- Cliente marca de hora em hora, 9h às 18h (decisão do dono do projeto). Encaixe da equipe aceita de 15 em 15.
- Express + SQLite do próprio Node + telas sem framework: pouco para instalar e fácil de explicar.
- Horário em minutos e data em texto; "agora" sempre no fuso da barbearia.
- Visual: a agenda é um pente, cada dente é um horário.
- Sem licença de código aberto: projeto de portfólio, com direitos reservados.
- Nome inventado (Pente Fino). A referência foi usada só para o funcionamento.

## Cuidados
- Regras mudam em `src/regras.js` e `src/agenda.js`, com teste junto.
- Nada de texto de usuário com innerHTML.

## Próximo passo
Explicar o código em partes curtas; rodar o agente auditor; decidir hospedagem.
