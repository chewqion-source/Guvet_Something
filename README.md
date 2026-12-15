# guvet

Single admin login on https://150.158.133.102:8080/. Sessions last up to eight hours and end on worker restart. Keep one synchronous Gunicorn worker for in-memory revocation.

Requires Ubuntu, nginx binary, python3-venv, standalone Certbot in /opt/guvet-certbot with the IP certificate installed, port 80 for renewal and 8080 for users. Store only a Werkzeug password hash at /etc/guvet/hash (root:www-data, 0640). Restart guvet-web after rotation.

Install requirements in a virtual environment and run python test_login.py, bash -n deploy.sh and sudo nginx -t -c "$PWD/nginx.conf". Commit and push main, verify remote HEAD, then run sudo bash deploy.sh. Check guvet-web, guvet-edge and guvet-renew.timer and verify public login and logout.
