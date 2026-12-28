# Porteira Aberta

Agenda, mapa e gestão de eventos rurais em todos os municípios do Brasil. Endereço previsto: https://porteira.m3d.pro

- `public/`: o app (HTML, CSS e JavaScript sem etapa de build), a base de municípios, a agenda e os ícones.
- `servidor.js`: contas, dados compartilhados e tempo real, com Node e SQLite, sem dependências externas.
- `deploy/instalar.sh`: sobe o contêiner em uma porta local livre a partir da 3100, configura o Nginx e o HTTPS.

## Antes de instalar

1. No DNS de `m3d.pro`, crie um registro **A**: nome `porteira`, valor o IP da VPS.
2. A VPS precisa de Docker e das portas 80 e 443 abertas.

## Instalar pelo terminal da VPS

```bash
sudo git clone https://github.com/LACibermedicina/Porteira /opt/porteira
cd /opt/porteira
sudo EMAIL=seu@email bash deploy/instalar.sh
```

O `EMAIL` vai para a Let's Encrypt, que emite o certificado. Ao rodar o instalador, você aceita os termos dela.
Se outro site já usa esse subdomínio, ou se a web é atendida por outro proxy, o instalador para sem alterar nada nele. Veja `deploy/PROXY.md`.

Para atualizar: `sudo bash /opt/porteira/deploy/atualizar.sh`. Roda em segundo plano, então o terminal pode fechar. Para ver o resultado, repita com `ver` no final.

## Instalar pelo GitHub, sem terminal

Em **Settings > Secrets and variables > Actions**, cadastre os segredos:

| Segredo | Valor |
|---|---|
| `VPS_HOST` | IP ou nome da VPS |
| `VPS_USER` | `root` ou usuário com sudo sem senha |
| `VPS_SSH_KEY` | chave privada SSH criada só para isso |
| `VPS_KNOWN_HOSTS` | saída de `ssh-keyscan IP_DA_VPS`, conferida por você |
| `VPS_PORT` | só se a porta SSH não for 22 |

Depois abra **Actions > Publicar na VPS > Run workflow**. Escolha um dos dois caminhos e fique nele.

## Depois de instalar

- **Administração:** crie sua conta no site e rode `sudo docker exec porteira-aberta node servidor.js admin seu@email`. Quem administra edita a agenda pública e modera mensagens.
- **Assistente de IA:** opcional. Preencha `ANTHROPIC_API_KEY` no `.env` da VPS e rode o instalador de novo. Cada conta faz até `IA_POR_DIA` perguntas; o custo é seu.
- **Cópia de segurança:** `sudo bash deploy/copia.sh` grava em `/var/backups/porteira`.

## Área interna (`/plan`)

Só contas de administração abrem `https://porteira.m3d.pro/plan`: métricas ao vivo, metas, roadmap, simulador e documentos. A pasta `plan/` guarda a página e os manuais. Plano de negócios, roadmap e `plano.json` são internos, ficam fora deste repositório público e vão para a VPS pelo botão **Enviar** da própria página.

## Rodar no computador

`npm start` e abra http://127.0.0.1:3000. Testes: `npm test`. Precisa de Node 22.13 ou mais novo.

## Limites conhecidos

- Não há recuperação de senha nem confirmação de e-mail, porque falta um serviço de envio.
- Não há pagamento. A inscrição registra interesse.
- O vídeo entre usuários abre no Jitsi Meet, um serviço externo.
- Antes de divulgar, publique um aviso de privacidade com o contato do responsável pelos dados (LGPD).

## Créditos

Ícones de linha: Lucide (licença ISC). Fontes: Fredoka, Figtree e Rokkitt (OFL), pelo Google Fonts. Municípios: kelvins/municipios-brasileiros. A fonte de cada data está em `public/eventos.json`.
