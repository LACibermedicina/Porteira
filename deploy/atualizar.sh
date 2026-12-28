#!/usr/bin/env bash
# Baixa a versão nova e instala em segundo plano, sem depender do terminal aberto.
# Uso: sudo bash /opt/porteira/deploy/atualizar.sh        Ver o resultado: sudo bash /opt/porteira/deploy/atualizar.sh ver
set -euo pipefail
P="$(cd "$(dirname "$0")/.." && pwd)"
[ "$(id -u)" = 0 ] || { echo "Rode com sudo."; exit 1; }
if [ "${1:-}" = ver ]; then journalctl -u porteira-instalar -n 15 --no-pager -o cat; exit 0; fi
if systemctl is-active --quiet porteira-instalar; then echo "Já há uma instalação em andamento. Veja com: sudo bash $P/deploy/atualizar.sh ver"; exit 0; fi
[ ! -d "$P/.git" ] || git -C "$P" pull --ff-only
systemd-run --quiet --collect --unit=porteira-instalar --setenv=HOME=/root --setenv=EMAIL="${EMAIL:-}" \
  --setenv=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin bash "$P/deploy/instalar.sh"
echo "Instalando em segundo plano. Em uns 2 minutos, veja com: sudo bash $P/deploy/atualizar.sh ver"
