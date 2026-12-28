# Outros proxies

Troque `3100` pela porta mostrada pelo instalador (também está em `PORTA_LOCAL`, no arquivo `.env`).
O proxy precisa informar o IP do visitante em `X-Real-IP`, usado nos limites de tentativas.

**Caddy**

```
porteira.m3d.pro {
    reverse_proxy 127.0.0.1:3100 {
        header_up X-Real-IP {remote_host}
        flush_interval -1
    }
}
```

**Apache** (módulos `proxy`, `proxy_http`, `headers` e `ssl`)

```
ProxyPreserveHost On
RequestHeader set X-Real-IP "expr=%{REMOTE_ADDR}"
ProxyPass        / http://127.0.0.1:3100/ flushpackets=on
ProxyPassReverse / http://127.0.0.1:3100/
```

**Nginx Proxy Manager, Traefik ou outro proxy em contêiner:** eles não enxergam o `127.0.0.1` da VPS. Ligue o proxy à rede `porteira_default` e aponte para `porteira-aberta:3000`.
