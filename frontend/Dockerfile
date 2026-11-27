# Stage 1: Local / Compose development server with Vite HMR
FROM node:22-slim AS dev

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 5173

CMD ["sh", "-c", "LOCK_HASH=$(sha256sum package-lock.json | awk '{print $1}'); if [ \"$(cat node_modules/.lockhash 2>/dev/null)\" != \"$LOCK_HASH\" ]; then npm ci && echo \"$LOCK_HASH\" > node_modules/.lockhash; fi && exec npm run dev -- --host 0.0.0.0 --port 5173"]

# Stage 2: Production static bundle build
FROM dev AS build

ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN npm run build

# Stage 3: Lightweight Nginx static server (optional prod profile)
FROM nginx:1.27-alpine AS prod

COPY --from=build /app/dist /usr/share/nginx/html
RUN printf 'server {\n\
    listen 80;\n\
    root /usr/share/nginx/html;\n\
    index index.html;\n\
    location /api/ {\n\
        proxy_pass http://backend:8000;\n\
        proxy_set_header Host $host;\n\
        proxy_set_header X-Real-IP $remote_addr;\n\
    }\n\
    location / {\n\
        try_files $uri $uri/ /index.html;\n\
    }\n\
}\n' > /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
