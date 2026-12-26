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
RUN mkdir -p /etc/nginx/snippets && \
    printf 'add_header X-Frame-Options "DENY" always;\nadd_header X-Content-Type-Options "nosniff" always;\nadd_header Referrer-Policy "strict-origin-when-cross-origin" always;\nadd_header Permissions-Policy "camera=(self), microphone=(self), display-capture=(self), geolocation=(self)" always;\nadd_header Cross-Origin-Opener-Policy "same-origin-allow-popups" always;\nadd_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;\nadd_header Content-Security-Policy "default-src \x27self\x27; script-src \x27self\x27 \x27wasm-unsafe-eval\x27 https://accounts.google.com https://apis.google.com https://www.google.com https://www.gstatic.com https://connect.facebook.net; style-src \x27self\x27 \x27unsafe-inline\x27 https://fonts.googleapis.com https://accounts.google.com; font-src \x27self\x27 data: https://fonts.gstatic.com; img-src \x27self\x27 data: blob: https:; media-src \x27self\x27 data: blob: https:; connect-src \x27self\x27 ws: wss: https:; frame-src \x27self\x27 https://accounts.google.com https://www.google.com https://www.facebook.com; worker-src \x27self\x27 blob:; object-src \x27none\x27; base-uri \x27self\x27; form-action \x27self\x27; frame-ancestors \x27none\x27" always;\n' > /etc/nginx/snippets/security-headers.conf && \
    printf 'server {\n  listen 8080;\n  server_tokens off;\n  root /usr/share/nginx/html;\n  index index.html;\n  client_max_body_size 50M;\n  resolver 127.0.0.11 valid=30s ipv6=off;\n  gzip on;\n  gzip_vary on;\n  gzip_min_length 1024;\n  gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss text/javascript image/svg+xml;\n  location /api/ {\n    set $backend_upstream http://backend:4000;\n    proxy_pass $backend_upstream;\n    proxy_http_version 1.1;\n    proxy_set_header Host $http_host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;\n    proxy_read_timeout 120s;\n  }\n  location /socket.io/ {\n    set $backend_upstream http://backend:4000;\n    proxy_pass $backend_upstream;\n    proxy_http_version 1.1;\n    proxy_set_header Upgrade $http_upgrade;\n    proxy_set_header Connection "upgrade";\n    proxy_set_header Host $http_host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;\n    proxy_read_timeout 86400s;\n  }\n  location /uploads/ {\n    set $backend_upstream http://backend:4000;\n    proxy_pass $backend_upstream;\n    proxy_http_version 1.1;\n    proxy_set_header Host $http_host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;\n    proxy_read_timeout 60s;\n  }\n  location /assets/ {\n    include /etc/nginx/snippets/security-headers.conf;\n    expires 1y;\n    add_header Cache-Control "public, max-age=31536000, immutable" always;\n  }\n  location = /index.html {\n    include /etc/nginx/snippets/security-headers.conf;\n    add_header Cache-Control "no-cache, no-store, must-revalidate" always;\n  }\n  location = /push-service-worker.js {\n    include /etc/nginx/snippets/security-headers.conf;\n    add_header Cache-Control "no-cache, no-store, must-revalidate" always;\n  }\n  location / {\n    include /etc/nginx/snippets/security-headers.conf;\n    try_files $uri $uri/ /index.html;\n  }\n}\n' > /etc/nginx/conf.d/default.conf
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null 2>&1 || exit 1
CMD ["nginx", "-g", "daemon off;"]
