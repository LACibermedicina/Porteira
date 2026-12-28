#!/usr/bin/env bash
# Cópia de segurança do banco. Uso: sudo bash deploy/copia.sh [pasta]
set -euo pipefail
umask 077; D="${1:-/var/backups/porteira}"; mkdir -p "$D"; N="porteira-$(date +%F-%H%M%S).db"
docker exec porteira-aberta node -e "const{DatabaseSync}=require('node:sqlite');new DatabaseSync('/dados/porteira.db').exec(\"VACUUM INTO '/dados/copia.db'\")"
docker cp -q porteira-aberta:/dados/copia.db "$D/$N"; docker exec porteira-aberta rm /dados/copia.db; echo "$D/$N"
# Documentos enviados pela área interna /plan
if docker exec porteira-aberta test -d /dados/plan; then docker cp -q porteira-aberta:/dados/plan - | gzip > "$D/${N%.db}-plan.tar.gz"; echo "$D/${N%.db}-plan.tar.gz"; fi
