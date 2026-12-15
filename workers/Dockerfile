# Stage 1: Install packages, create Prisma Client, build TypeScript, and install oasdiff.
FROM node:22-alpine AS builder

WORKDIR /app

# OpenSSL is needed for Prisma. curl and tar are used to install oasdiff.
RUN apk add --no-cache openssl curl tar \
  && curl -fsSL https://raw.githubusercontent.com/oasdiff/oasdiff/main/install.sh | INSTALL_DIR=/usr/local/bin sh \
  && oasdiff --version

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# Stage 2: Create a small production environment and run the worker without root access.
FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache openssl

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/dist ./dist
COPY --from=builder /usr/local/bin/oasdiff /usr/local/bin/oasdiff

RUN chown -R node:node /app
USER node

CMD ["node", "dist/index.js"]
