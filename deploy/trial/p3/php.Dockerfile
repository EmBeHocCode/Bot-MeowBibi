ARG PHP_BASE
FROM ${PHP_BASE}
RUN apk add --no-cache ca-certificates curl oniguruma \
    && apk add --no-cache --virtual .p3-build $PHPIZE_DEPS oniguruma-dev \
    && docker-php-ext-install -j1 mysqli pdo_mysql mbstring \
    && apk del .p3-build
COPY php.ini /usr/local/etc/php/conf.d/p3.ini
COPY fpm.conf /usr/local/etc/php-fpm.d/zz-p3.conf
