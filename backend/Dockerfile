# Stage 1: Install dependencies, generate Prisma Client, build TypeScript, and download oasdiff.
FROM node:22-alpine AS builder

WORKDIR /app

# Prisma needs OpenSSL. Curl and tar are used to download the Linux oasdiff binary.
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

# Stage 2: Create a smaller production image that runs as a non-root user.
FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

# Prisma Client and prisma migrate deploy need OpenSSL at runtime.
RUN apk add --no-cache openssl

COPY package*.json ./
# Install production dependencies and Prisma CLI so the app can run `prisma migrate deploy` at startup without internet access.
RUN npm ci --omit=dev \
  && npm install --no-save prisma@^6.6.0 \
  && npm cache clean --force

# Copy the generated Prisma Client, schema and migrations, compiled files, and oasdiff binary.
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/dist ./dist
COPY --from=builder /usr/local/bin/oasdiff /usr/local/bin/oasdiff

# Give the built-in non-root node user ownership of the app files.
RUN chown -R node:node /app
USER node

EXPOSE 4000

CMD ["node", "dist/server.js"]
