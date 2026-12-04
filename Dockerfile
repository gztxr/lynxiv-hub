# Lynxiv Hub server (phone/browser app + API). The desktop app is optional and not included.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY server.js phone-link.js ./
COPY app/hub ./app/hub
COPY app/fonts ./app/fonts
COPY library ./library
COPY lib ./lib
RUN mkdir -p /data && chown node:node /data
ENV STOCK_ON_HAND_DIR=/data STOCK_PRINT_LINK=1 NODE_ENV=production
VOLUME /data
EXPOSE 8787
USER node
CMD ["node", "server.js"]
