# guvet

Single admin login on https://150.158.133.102:8080/. Sessions last up to eight hours and end on worker restart. Keep one synchronous Gunicorn worker for in-memory revocation.

Requires Ubuntu, nginx binary, python3-venv, standalone Certbot in /opt/guvet-certbot with the IP certificate installed, port 80 for renewal and 8080 for users. Store only a Werkzeug password hash at /etc/guvet/hash (root:www-data, 0640). Restart guvet-web after rotation.

Install requirements in a virtual environment and run python test_login.py, bash -n deploy.sh and sudo nginx -t -c "$PWD/nginx.conf". Commit and push main, verify remote HEAD, then run sudo bash deploy.sh. Check guvet-web, guvet-edge and guvet-renew.timer and verify public login and logout.

## Excel ranking

The authenticated home page processes one unencrypted .xlsx file (up to 20 MiB) in the browser using bundled JSZip 3.10.1. No upload endpoint. The first worksheet must include both named sections and their metric headers. Recalculate formulas in Excel and save before importing. The downloaded titles are snapshots.

Score each positive metric relative to its group maximum and CPTI as minimum divided by current cost. All-zero benefit columns contribute zero. A zero cost receives full credit. Ties preserve source order. The default weights are 30/30/20/20 for scene GMV, ROI, i+TI and CPTI and 70/30 for content GMV and ROI. Export all scenes and the first five content types.

Run node test_rank.cjs sample.xlsx result.xlsx with Playwright and Chrome installed, using the reference dashboard as sample. Set GUVET_URL and GUVET_PASSWORD_FILE to test a deployed instance. Keep test workbooks and credentials outside Git.
