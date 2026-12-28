FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 DIR_MIDIA=/dados/midia
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/db ./db
COPY --from=build /app/.next/standalone ./site
COPY --from=build /app/.next/static ./site/.next/static
COPY --from=build /app/public ./site/public
RUN mkdir -p /dados/midia && chown -R node:node /dados
USER node
EXPOSE 3000
# Site por padrão. O worker usa a mesma imagem com "node dist/index.js".
CMD ["node", "site/server.js"]
