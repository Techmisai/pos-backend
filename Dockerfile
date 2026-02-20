# ---------- Builder ----------
FROM node:20-alpine AS builder

WORKDIR /app

# install deps
COPY package*.json ./
RUN npm ci

# copy project
COPY . .

# build typescript
RUN npm run build

# prisma client
RUN npx prisma generate || true


# ---------- Runner ----------
FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

# copy only required runtime files
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/dist ./dist

EXPOSE 4000

CMD ["node", "dist/index.js"]