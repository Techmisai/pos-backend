FROM node:20-alpine

WORKDIR /app

RUN apk add --no-cache openssl

COPY package*.json ./
RUN npm ci --include=dev

COPY . .

RUN npx prisma generate || true

ENV NODE_ENV=production

EXPOSE 4000

CMD ["node", "--loader", "ts-node/esm", "src/index.ts"]