FROM node:22-alpine
WORKDIR /app
COPY package.json LICENSE ./
COPY src ./src
COPY start.mjs ./
ENV NODE_ENV=production PORT=7000 DATA_DIR=/data
EXPOSE 7000
CMD ["node", "/app/start.mjs"]
