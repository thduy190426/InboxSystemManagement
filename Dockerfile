FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=/api
ARG VITE_SITE_URL=
ARG VITE_GOOGLE_CLIENT_ID=
ARG VITE_FACEBOOK_APP_ID=
ARG VITE_RECAPTCHA_SITE_KEY=
ARG VITE_RECAPTCHA_ENABLED=false
ARG VITE_GIPHY_API_KEY=
ARG VITE_RTC_ICE_SERVERS=
ENV VITE_API_URL=$VITE_API_URL \
    VITE_SITE_URL=$VITE_SITE_URL \
    VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID \
    VITE_FACEBOOK_APP_ID=$VITE_FACEBOOK_APP_ID \
    VITE_RECAPTCHA_SITE_KEY=$VITE_RECAPTCHA_SITE_KEY \
    VITE_RECAPTCHA_ENABLED=$VITE_RECAPTCHA_ENABLED \
    VITE_GIPHY_API_KEY=$VITE_GIPHY_API_KEY \
    VITE_RTC_ICE_SERVERS=$VITE_RTC_ICE_SERVERS
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY --from=builder /app/dist /usr/share/nginx/html
COPY deploy/nginx/spa-security-headers.conf /etc/nginx/snippets/security-headers.conf
RUN printf 'upstream backend_pool {\n  server backend:4000;\n  keepalive 32;\n  keepalive_timeout 60s;\n}\nserver {\n  listen 8080;\n  server_tokens off;\n  root /usr/share/nginx/html;\n  index index.html;\n  client_max_body_size 55M;\n  sendfile on;\n  tcp_nopush on;\n  tcp_nodelay on;\n  open_file_cache max=1000 inactive=20s;\n  open_file_cache_valid 30s;\n  open_file_cache_min_uses 2;\n  gzip on;\n  gzip_static on;\n  gzip_comp_level 5;\n  gzip_vary on;\n  gzip_min_length 1024;\n  gzip_types text/plain text/css application/json application/javascript application/manifest+json text/xml application/xml application/xml+rss text/javascript image/svg+xml;\n  location /api/ {\n    proxy_pass http://backend_pool;\n    proxy_http_version 1.1;\n    proxy_set_header Connection "";\n    proxy_set_header Host $http_host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;\n    proxy_read_timeout 120s;\n  }\n  location /socket.io/ {\n    proxy_pass http://backend_pool;\n    proxy_http_version 1.1;\n    proxy_set_header Upgrade $http_upgrade;\n    proxy_set_header Connection "upgrade";\n    proxy_set_header Host $http_host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;\n    proxy_read_timeout 86400s;\n    proxy_send_timeout 86400s;\n  }\n  location /uploads/ {\n    proxy_pass http://backend_pool;\n    proxy_http_version 1.1;\n    proxy_set_header Connection "";\n    proxy_set_header Host $http_host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;\n    proxy_read_timeout 60s;\n  }\n  location /assets/ {\n    include /etc/nginx/snippets/security-headers.conf;\n    expires 1y;\n    add_header Cache-Control "public, max-age=31536000, immutable" always;\n  }\n  location ^~ /audio/ {\n    include /etc/nginx/snippets/security-headers.conf;\n    add_header Cache-Control "public, max-age=86400, stale-while-revalidate=604800" always;\n  }\n  location = /Favicon.png {\n    include /etc/nginx/snippets/security-headers.conf;\n    add_header Cache-Control "public, max-age=86400, stale-while-revalidate=604800" always;\n  }\n  location = /index.html {\n    include /etc/nginx/snippets/security-headers.conf;\n    add_header Cache-Control "no-cache, must-revalidate" always;\n  }\n  location = /push-service-worker.js {\n    include /etc/nginx/snippets/security-headers.conf;\n    add_header Cache-Control "no-cache, must-revalidate" always;\n  }\n  location = /registerSW.js {\n    include /etc/nginx/snippets/security-headers.conf;\n    add_header Cache-Control "no-cache, must-revalidate" always;\n  }\n  location = /manifest.webmanifest {\n    include /etc/nginx/snippets/security-headers.conf;\n    add_header Cache-Control "no-cache, must-revalidate" always;\n  }\n  location / {\n    include /etc/nginx/snippets/security-headers.conf;\n    try_files $uri $uri/ /index.html;\n  }\n}\n' > /etc/nginx/conf.d/default.conf
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null 2>&1 || exit 1
CMD ["nginx", "-g", "daemon off;"]
