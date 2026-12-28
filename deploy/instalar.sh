#!/usr/bin/env bash
# Instala ou atualiza a Porteira Aberta nesta VPS: contêiner em porta local livre + proxy reverso no Nginx + HTTPS.
# Uso: sudo bash deploy/instalar.sh            (na pasta do projeto)
# Opcional: DOMINIO=outro.site EMAIL=voce@site PORTA_INICIAL=3100
set -Eeuo pipefail
DOMINIO="${DOMINIO:-porteira.m3d.pro}"; PORTA_INICIAL="${PORTA_INICIAL:-3100}"; EMAIL="${EMAIL:-}"
cd "$(dirname "$0")/.."
diz(){ printf '\n==> %s\n' "$*"; }; para(){ printf '\nPAROU: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || para "rode com sudo."
[[ "$DOMINIO" =~ ^[a-z0-9.-]+$ ]] || para "domínio inválido."
[[ "$PORTA_INICIAL" =~ ^[0-9]+$ ]] && [ "$PORTA_INICIAL" -gt 1000 ] || para "PORTA_INICIAL precisa ser maior que 1000."
command -v docker >/dev/null && docker compose version >/dev/null 2>&1 || para "falta o Docker com o plugin compose: https://docs.docker.com/engine/install/"
command -v ss >/dev/null || para "falta o comando ss (pacote iproute2)."
ocupada(){ [ -n "$(ss -Hltn "sport = :$1")" ]; }

# 1. Porta: mantém a que já foi escolhida; na primeira vez, procura uma livre.
[ -f .env ] || cp .env.exemplo .env
chmod 600 .env
poe(){ if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
if docker ps -a --format '{{.Names}}' | grep -qx porteira-aberta; then
  PORTA="$(sed -n 's/^PORTA_LOCAL=//p' .env)"
else
  PORTA="$PORTA_INICIAL"
  while ocupada "$PORTA"; do PORTA=$((PORTA+1)); [ "$PORTA" -le 65000 ] || para "não achei porta livre."; done
fi
[[ "$PORTA" =~ ^[0-9]+$ ]] || para "PORTA_LOCAL inválida no .env."
poe PORTA_LOCAL "$PORTA"; poe SITE "https://$DOMINIO"
diz "Porta local: $PORTA"

# 2. Aplicativo
diz "Subindo o aplicativo"
docker compose up -d --build
for i in $(seq 1 30); do curl -fsS --noproxy "*" "http://127.0.0.1:$PORTA/saude" >/dev/null 2>&1 && break; [ "$i" = 30 ] && { docker compose logs --tail 40; para "o aplicativo não respondeu."; }; sleep 1; done
echo "Aplicativo respondendo."

# 3. Proxy reverso
if ! command -v nginx >/dev/null || ! systemctl is-active --quiet nginx; then
  echo; echo "Quem usa as portas 80 e 443 nesta VPS:"; ss -ltnp '( sport = :80 or sport = :443 )' || true
  if [ -n "$(ss -Hltn '( sport = :80 or sport = :443 )')" ]; then
    para "outro programa já atende a web aqui, então não mexi nele. O aplicativo está pronto em http://127.0.0.1:$PORTA. Aponte $DOMINIO para esse endereço no seu proxy (exemplos em deploy/PROXY.md)."
  fi
  command -v apt-get >/dev/null || para "instale o Nginx e rode de novo."
  diz "Instalando o Nginx"; apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nginx; systemctl enable --now nginx
fi
if [ -d /etc/nginx/sites-available ]; then ARQ=/etc/nginx/sites-available/$DOMINIO.conf; LIGA=/etc/nginx/sites-enabled/$DOMINIO.conf; else ARQ=/etc/nginx/conf.d/$DOMINIO.conf; LIGA=""; fi
OUTRO="$(grep -RlsE "server_name[^;]*[[:space:]]${DOMINIO//./\\.}([[:space:]]|;)" /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | grep -vxF -e "$ARQ" -e "$LIGA" || true)"
[ -z "$OUTRO" ] || para "$DOMINIO já está configurado em: $OUTRO. Não alterei esse arquivo."
CERT=/etc/letsencrypt/live/$DOMINIO
escreve(){ # $1 = 1 com HTTPS
  local loc="
    client_max_body_size 1m;
    location / {
        proxy_pass http://127.0.0.1:$PORTA;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header Connection \"\";
    }
    location = /api/aovivo {
        proxy_pass http://127.0.0.1:$PORTA;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header Connection \"\";
        proxy_buffering off;
        proxy_read_timeout 1h;
    }"
  local v6=""; [ -s /proc/net/if_inet6 ] && v6=1
  { echo "# Gerado por deploy/instalar.sh"
    echo "server {"; echo "    listen 80;"; [ -z "$v6" ] || echo "    listen [::]:80;"; echo "    server_name $DOMINIO;"
    echo "    location ^~ /.well-known/acme-challenge/ { root /var/www/porteira-acme; }"
    if [ "$1" = 1 ]; then echo "    location / { return 301 https://\$host\$request_uri; }"; echo "}"
      echo "server {"; echo "    listen 443 ssl;"; [ -z "$v6" ] || echo "    listen [::]:443 ssl;"; echo "    server_name $DOMINIO;"
      echo "    ssl_certificate $CERT/fullchain.pem;"; echo "    ssl_certificate_key $CERT/privkey.pem;"; echo "    ssl_protocols TLSv1.2 TLSv1.3;"; echo "    gzip on; gzip_types text/css text/javascript application/json;"
      echo "$loc"; echo "}"
    else echo "    location / { return 503; }"; echo "}"; fi
  } > "$ARQ"
}
aplica(){ # testa antes de recarregar; se falhar, volta ao que era
  local copia; copia="$(mktemp)"; local havia=0; [ -f "$ARQ" ] && { cp "$ARQ" "$copia"; havia=1; }
  escreve "$1"; [ -z "$LIGA" ] || ln -sfn "$ARQ" "$LIGA"
  if ! nginx -t; then if [ $havia = 1 ]; then cp "$copia" "$ARQ"; else rm -f "$ARQ" ${LIGA:+"$LIGA"}; fi; rm -f "$copia"; para "o Nginx recusou a configuração; desfiz a mudança e os outros sites não foram afetados."; fi
  rm -f "$copia"; systemctl reload nginx
}
mkdir -p /var/www/porteira-acme

# 4. HTTPS
if [ ! -f "$CERT/fullchain.pem" ]; then
  getent ahosts "$DOMINIO" >/dev/null || para "$DOMINIO ainda não aponta para esta VPS. Crie um registro DNS tipo A com o IP dela e rode de novo. O aplicativo já está em http://127.0.0.1:$PORTA."
  if ! command -v certbot >/dev/null; then command -v apt-get >/dev/null || para "instale o certbot e rode de novo."; diz "Instalando o certbot"; apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot; fi
  aplica 0
  diz "Pedindo o certificado HTTPS"
  if [ -n "$EMAIL" ]; then CONTATO=(-m "$EMAIL"); else CONTATO=(--register-unsafely-without-email); fi
  certbot certonly --webroot -w /var/www/porteira-acme -d "$DOMINIO" --non-interactive --agree-tos "${CONTATO[@]}" --deploy-hook "systemctl reload nginx" \
    || para "não saiu o certificado. Confira se $DOMINIO aponta para o IP desta VPS e se as portas 80 e 443 estão abertas no firewall. Depois rode de novo."
fi
aplica 1
curl -fsS --noproxy "*" --resolve "$DOMINIO:443:127.0.0.1" "https://$DOMINIO/saude" >/dev/null || para "o Nginx não chegou ao aplicativo."
diz "No ar: https://$DOMINIO (porta local $PORTA)"
echo "Crie sua conta no site e depois rode: sudo docker exec porteira-aberta node servidor.js admin SEU_EMAIL"
