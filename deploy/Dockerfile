# Flagr's server, with the Flagsmith CLI v2 it runs for every admin action.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://github.com/Flagsmith/flagsmith-cli/releases/download/v2.0.0/flagsmith_2.0.0_linux_amd64.tar.gz \
    | tar -xz -C /usr/local/bin flagsmith \
 && flagsmith --version
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build:ui
ENV HOST=0.0.0.0 PORT=4020
EXPOSE 4020
CMD ["npx", "tsx", "src/index.ts"]
