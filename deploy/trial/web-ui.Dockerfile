# Reuse the verified trial nginx image without pulling or changing proxy settings.
FROM basjoo-trial-web:b0-20261130
COPY deploy/trial/web/dist /usr/share/nginx/html
