#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

command -v python3 >/dev/null
sudo -v
if ! sudo systemctl is-active --quiet guvet-web; then
  if sudo ss -H -ltn 'sport = :8080' | grep -q .; then
    echo 'Port 8080 is occupied. Review the listener before deploying:' >&2
    sudo ss -ltnp 'sport = :8080'
    exit 1
  fi
fi

sudo install -d -m 755 /var/www/guvet
sudo install -m 644 index.html /var/www/guvet/index.html
python_path="$(command -v python3)"
sudo tee /etc/systemd/system/guvet-web.service >/dev/null <<EOF
[Unit]
Description=Guvet test page on port 8080
After=network.target

[Service]
User=www-data
Group=www-data
ExecStart=${python_path} -m http.server 8080 --bind 0.0.0.0 --directory /var/www/guvet
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable guvet-web
sudo systemctl restart guvet-web
curl --fail --silent --show-error --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:8080/
echo
echo 'Deployed. Allow inbound TCP 8080 in the cloud firewall to access the page.'
