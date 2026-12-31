FROM node:22.16-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server/src ./src

RUN mkdir -p /data && chown -R node:node /app /data
USER node

ENV PORT=5000
ENV DATABASE_PATH=/data/apextrade.sqlite
EXPOSE 5000

CMD ["npm", "start"]
