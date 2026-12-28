#!/usr/bin/env bash
# Instala ou atualiza a Porteira Aberta nesta VPS: contêiner em porta local livre + proxy reverso no Nginx + HTTPS.
# Uso: sudo bash deploy/instalar.sh            (na pasta do projeto)
# Opcional: DOMINIO=outro.site EMAIL=voce@site PORTA_INICIAL=3100
set -Eeuo pipefail
DOMINIO="${DOMINIO:-porteira.m3d.pro}"; PORTA_INICIAL="${PORTA_INICIAL:-3100}"; EMAIL="${EMAIL:-}"
cd "$(dirname "$0")/.."
diz(){ printf '\n==> %s\n' "$*"; }; para(){ printf '\nPAROU: %s\n' "$*" >&2; exit 1; }
trap 'printf "\nPAROU: erro na linha %s, no comando: %s\n" "$LINENO" "$BASH_COMMAND" >&2' ERR
[ "$(id -u)" = 0 ] || para "rode com sudo."
[[ "$DOMINIO" =~ ^[a-z0-9.-]+$ ]] || para "domínio inválido."
[[ "$PORTA_INICIAL" =~ ^[0-9]+$ ]] && [ "$PORTA_INICIAL" -gt 1000 ] || para "PORTA_INICIAL precisa ser maior que 1000."
command -v docker >/dev/null || para "falta o Docker: https://docs.docker.com/engine/install/"
docker info >/dev/null 2>&1 || para "o Docker está instalado, mas não está rodando. Tente: sudo systemctl start docker"
command -v curl >/dev/null || para "falta o curl. Instale com: sudo apt-get install -y curl"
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
docker build -t porteira-aberta .
docker rm -f porteira-aberta >/dev/null 2>&1 || true   # os dados ficam no volume porteira_dados
docker run -d --name porteira-aberta --restart unless-stopped --init --env-file .env \
  -e "VERSAO=$(git rev-parse --short HEAD 2>/dev/null || echo desconhecida)" \
  -p "127.0.0.1:$PORTA:3000" -v porteira_dados:/dados --read-only --tmpfs /tmp \
  --cap-drop ALL --security-opt no-new-privileges:true --memory 512m porteira-aberta >/dev/null
for i in $(seq 1 30); do curl -fsS --noproxy "*" "http://127.0.0.1:$PORTA/saude" >/dev/null 2>&1 && break; [ "$i" = 30 ] && { docker logs --tail 40 porteira-aberta; para "o aplicativo não respondeu."; }; sleep 1; done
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
# Escuta nos mesmos endereços que os outros sites. Se eles usam um IP fixo ("listen 1.2.3.4:80"),
# um "listen 80" comum nunca seria escolhido pelo Nginx e poderia nem abrir.
ESCUTAS="$(nginx -T 2>/dev/null | awk -v meu="# configuration file $ARQ:" -v liga="# configuration file $LIGA:" '/^# configuration file /{fora=($0==meu||$0==liga);next} !fora{sub(/#.*/,""); print}' | grep -oE '(^|[[:space:];{])listen[[:space:]]+[^[:space:];]+' | awk '{print $NF}' | sort -u || true)"
escutas(){ # $1 = porta, $2 = complemento
  local e achou=""; for e in $ESCUTAS; do
    case "$e" in "$1"|"*:$1"|"0.0.0.0:$1") e="$1";; *":$1") ;; *) continue;; esac
    [[ "$e" == 127.* || "$e" == localhost:* || "$e" == "[::1]:"* ]] && continue
    case " $achou " in *" $e "*) continue;; esac
    achou="$achou $e"; echo "    listen $e$2;"
  done
  [ -n "$achou" ] || { echo "    listen $1$2;"; [ ! -s /proc/net/if_inet6 ] || echo "    listen [::]:$1$2;"; }
}
escreve(){ # $1 = 1 com HTTPS
  local loc="
    client_max_body_size 21m;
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
  { echo "# Gerado por deploy/instalar.sh"
    echo "server {"; escutas 80 ""; echo "    server_name $DOMINIO;"
    echo "    location ^~ /.well-known/acme-challenge/ { root /var/www/porteira-acme; }"
    if [ "$1" = 1 ]; then echo "    location / { return 301 https://\$host\$request_uri; }"; echo "}"
      echo "server {"; escutas 443 " ssl"; echo "    server_name $DOMINIO;"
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
IPT="$(escutas 443 "" | sed -nE 's/^ *listen ([0-9.]+):443;$/\1/p' | head -1)"; IPT="${IPT:-127.0.0.1}"
sleep 1
curl -fsS --noproxy "*" --resolve "$DOMINIO:443:$IPT" "https://$DOMINIO/saude" >/dev/null || para "o Nginx recarregou, mas $DOMINIO ainda não chega ao aplicativo. Veja: sudo tail -20 /var/log/nginx/error.log"
diz "No ar: https://$DOMINIO (porta local $PORTA)"
echo "Crie sua conta no site e depois rode: sudo docker exec porteira-aberta node servidor.js admin SEU_EMAIL"
