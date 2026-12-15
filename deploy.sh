#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
test "$(id -u)" = 0
test -s /etc/guvet/hash
nginx -t -c "$PWD/nginx.conf"
dest=/var/www/guvet
install -d "$dest"
install -d "$dest/static"
install -d "$dest/static/ocr"
install -m644 static/ocr/* "$dest/static/ocr/"
install -m644 static/photo.js static/rank.js static/board.js static/jszip.min.js static/JSZip-LICENSE.txt "$dest/static/"
install -m644 app.py login.html index.html nginx.conf "$dest/"
python3 -m venv /opt/guvet-runtime
/opt/guvet-runtime/bin/pip install -q -r requirements.txt
cd /etc/systemd/system
cat >guvet-web.service <<'EOF'
[Unit]
Description=Guvet login
After=network.target
[Service]
User=www-data
WorkingDirectory=/var/www/guvet
Environment=GUVET_HASH=/etc/guvet/hash
ExecStart=/opt/guvet-runtime/bin/gunicorn -w 1 -b 127.0.0.1:18081 app:app
Restart=on-failure
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
[Install]
WantedBy=multi-user.target
EOF
cat >guvet-edge.service <<'EOF'
[Unit]
Description=Guvet HTTPS
After=network.target guvet-web.service
[Service]
ExecStart=/usr/sbin/nginx -c /var/www/guvet/nginx.conf -g "daemon off;"
ExecReload=/bin/kill -HUP $MAINPID
Restart=on-failure
[Install]
WantedBy=multi-user.target
EOF
cat >guvet-renew.service <<'EOF'
[Unit]
Description=Renew Guvet TLS certificate
[Service]
Type=oneshot
ExecStart=/opt/guvet-certbot/bin/certbot renew --cert-name 150.158.133.102 --deploy-hook "systemctl reload guvet-edge"
EOF
cat >guvet-renew.timer <<'EOF'
[Unit]
Description=Check Guvet certificate twice daily
[Timer]
OnCalendar=*-*-* 03,15:00:00
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable guvet-web guvet-edge guvet-renew.timer
systemctl restart guvet-web
systemctl restart guvet-edge guvet-renew.timer
curl -fsS --retry 6 --retry-connrefused --retry-delay 1 --connect-to 150.158.133.102:8080:127.0.0.1:8080 https://150.158.133.102:8080/login >/dev/null
