FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
# A sessão do WhatsApp fica no volume montado em /data (configure no Railway)
ENV AUTH_DIR=/data/auth
CMD ["node", "src/index.js"]
