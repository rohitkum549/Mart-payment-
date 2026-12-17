FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS build
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.js ./
COPY shared/ shared/
COPY web/ web/
RUN npm run build && npm run build:platform

FROM base AS runtime
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force && mkdir .data && chown node:node .data
COPY --from=build /app/dist/ dist/
COPY --from=build /app/dist-platform/ dist-platform/
COPY server/ server/
COPY shared/ shared/
COPY docs/openapi.yaml docs/platform.openapi.yaml docs/
RUN chmod a+r package.json && chmod -R a+rX server shared docs dist dist-platform
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 SWIFTCART_STAGE=production SWIFTCART_MODE=razorpay
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:3000/healthz').then(r=>{if(!r.ok)process.exit(1)})"]
CMD ["node","server/index.js"]
