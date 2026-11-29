FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_WORKBENCH_DURABLE=1
ENV NEXT_PUBLIC_WORKBENCH_DURABLE=$NEXT_PUBLIC_WORKBENCH_DURABLE
RUN npm run build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["./node_modules/.bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
