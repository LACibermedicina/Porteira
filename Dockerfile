FROM node:24-alpine
WORKDIR /app
COPY package.json servidor.js ./
COPY public ./public
COPY plan ./plan
RUN mkdir /dados && chown node:node /dados
ENV ENDERECO=0.0.0.0 PORTA=3000 DADOS=/dados NODE_ENV=production
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=4s CMD wget -qO- http://127.0.0.1:3000/saude || exit 1
CMD ["node", "servidor.js"]
