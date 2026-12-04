# menina-whatsapp

Ponte entre o **WhatsApp Web** e a **Menina**, a assistente da Efficaz Factoring.
Mantém a sessão do WhatsApp ligada o tempo todo, o que a Vercel não faz. Cada mensagem recebida vai para o
sistema (`POST /api/menina/whatsapp`), e a resposta da Menina volta para o WhatsApp.

> ⚠️ O WhatsApp Web não é a API oficial. Use um **chip dedicado** à Menina e não mande mensagens em massa
> para números que não salvaram o contato.

## Publicar no Railway (uma vez)

1. **Gere o token** no sistema, em Configurações › Menina › WhatsApp › *Gerar token*. Copie o token; ele não aparece de novo.
2. No Railway, crie um projeto em **New Project › Deploy from GitHub repo** e escolha `Efficaz-Factoring`.
3. Não precisa mexer em Settings: o `railway.json` da raiz do repositório já manda o Railway construir só a
   ponte (`menina-whatsapp/Dockerfile.raiz`) e só refazer o deploy quando esta pasta mudar.
   Se preferir, também funciona com **Root Directory** = `menina-whatsapp` (aí vale o `railway.json` desta pasta).
   **Não** cadastre as variáveis "sugeridas" pelo Railway (DATABASE_URL, NEXTAUTH…): são do site, não da ponte.
4. Em **Variables**, cadastre:
   | Variável | Valor |
   |---|---|
   | `SISTEMA_URL` | `https://grupoefficaz.com.br` |
   | `PONTE_TOKEN` | o token do passo 1 |
5. Em **Volumes**, crie um volume montado em **`/data`**. É nele que fica a sessão do WhatsApp; sem ele, seria preciso escanear o QR a cada deploy.
6. Mande publicar (**Deploy**). Em até 20 segundos o **QR code** aparece em Configurações › Menina.
   No celular do chip da Menina, abra WhatsApp › Configurações › Dispositivos conectados › Conectar dispositivo.
7. Depois de conectado, marque no painel os grupos que a Menina deve acompanhar e salve.

## Como funciona

- A cada 20 s a ponte manda o status (QR, conectado/desconectado, grupos) para `POST /api/menina/ponte/status`
  e recebe os comandos do painel (desconectar, atualizar grupos, enviar aviso).
- **Admin e operadores** cadastrados no painel conversam com a Menina.
- **Números não cadastrados** recebem só a apresentação da empresa. Se insistirem, a Menina avisa que um atendente
  vai entrar em contato e avisa o administrador.
- **Grupos marcados**: a Menina lê as mensagens para ter contexto, mas só responde quando alguém da equipe a chama
  ("Menina, …"), menciona (@) ou responde a uma mensagem dela.
- Mensagens recebidas enquanto o serviço estava fora do ar (mais de 5 minutos antes) não são respondidas.

## Rodar localmente

```bash
cd menina-whatsapp
npm install
SISTEMA_URL=http://localhost:3000 PONTE_TOKEN=mna_... npm start
```
