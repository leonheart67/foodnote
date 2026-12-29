FROM node:20-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    NODE_ENV=production \
    NODE_PATH=/srv/node_modules:/app/node_modules \
    PATH=/srv/node_modules/.bin:/app/node_modules/.bin:$PATH \
    PYTHON=/usr/bin/python3 \
    npm_config_python=/usr/bin/python3

RUN apt-get -o Acquire::Retries=5 update \
 && apt-get install -y --no-install-recommends \
      tesseract-ocr \
      tesseract-ocr-fra \
      tesseract-ocr-eng \
      imagemagick \
      ca-certificates \
      curl \
      python3 \
      make \
      g++ \
      pkg-config \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dépendances Node installées à la construction de l'image, pas à chaque démarrage.
# npm 10+ refuse `npm config set python`; on passe donc par ENV npm_config_python.
# /app peut ensuite être monté en lecture seule sans cacher /srv/node_modules.
COPY package.json /tmp/foodnote-package.json
RUN mkdir -p /srv/node_modules \
 && cp /tmp/foodnote-package.json /srv/package.json \
 && npm install --prefix /srv --omit=dev --no-audit --no-fund

# Le code applicatif est COPIÉ dans l'image : une image = une version exacte (foodnote:<version>).
# Les données restent hors de l'image, dans le volume monté sur /data (jamais copiées ici).
# Le .dockerignore exclut database/, node_modules/, .git et les sauvegardes.
COPY . /app

CMD ["sh", "/app/scripts/runtime/start.sh"]
