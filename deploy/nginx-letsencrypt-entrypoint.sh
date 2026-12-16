#!/bin/sh
# Render only the validated proxy settings. Keep native NGINX variables intact.
set -eu
export LC_ALL=C
umask 077

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}

LE_DOMAIN=${LE_DOMAIN:-}
LE_HTTPS_PUBLIC_PORT=${LE_HTTPS_PUBLIC_PORT:-443}

# Reject whitespace (including newlines) and NGINX metacharacters before
# validating DNS labels. Match the DNS-01 setup's domain restrictions.
case "$LE_DOMAIN" in
    ''|*[!A-Za-z0-9.-]*) fail 'LE_DOMAIN must be a valid fully qualified DNS name.' ;;
esac
printf '%s\n' "$LE_DOMAIN" | awk -F '.' '
    NF < 2 || length($0) > 253 || $NF !~ /[A-Za-z]/ { exit 1 }
    tolower($NF) ~ /^(local|localhost|invalid|test|example)$/ { exit 1 }
    {
        for (i=1;i<=NF;i++) if(length($i)<1 || length($i)>63 ||
            $i !~ /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/) exit 1
    }
' || fail 'LE_DOMAIN must be a valid fully qualified DNS name.'

case "$LE_HTTPS_PUBLIC_PORT" in
    *[!0-9]*) fail 'LE_HTTPS_PUBLIC_PORT must be an integer in 1..65535.' ;;
esac
# Normalize leading zeroes without shell arithmetic or integer overflow.
LE_HTTPS_PUBLIC_PORT=$(printf '%s\n' "$LE_HTTPS_PUBLIC_PORT" | awk '
    $0+0 >= 1 && $0+0 <= 65535 { printf "%d\n", $0; next }
    { exit 1 }
') || fail 'LE_HTTPS_PUBLIC_PORT must be an integer in 1..65535.'
export LE_DOMAIN LE_HTTPS_PUBLIC_PORT

envsubst '${LE_DOMAIN} ${LE_HTTPS_PUBLIC_PORT}' \
    < /etc/nginx/wcm-letsencrypt.conf.template \
    > /etc/nginx/conf.d/default.conf
nginx -t
exec nginx -g 'daemon off;'
