# guvet

A static test page displaying `guvet`.

## Local preview

```bash
python3 -m http.server 8080 --directory .
```

## Deploy to Ubuntu

Requires Git, Python 3, systemd, and sudo. The script installs only the page into
`/var/www/guvet`, starts the `guvet-web` service on port 8080, and enables startup
after reboot. It stops if another service already occupies port 8080.

```bash
git clone https://github.com/chewqion-source/Guvet_Something.git
cd Guvet_Something
bash deploy.sh
```

Allow inbound TCP 8080 in the Tencent Cloud security group. If UFW is active,
allow TCP 8080 there as well. Visit http://150.158.133.102:8080/ using HTTP.
This Python server is intended for the test page.

## Update

Commit and push changes to GitHub before deploying. On the server:

```bash
cd ~/Guvet_Something
git pull --ff-only origin main
bash deploy.sh
```
