import os
import secrets
import time
from collections import OrderedDict
from pathlib import Path

from flask import Flask, abort, redirect, render_template, request, session
from werkzeug.security import check_password_hash

app = Flask(__name__, template_folder=".")
app.config.update(SECRET_KEY=secrets.token_bytes(32), SESSION_COOKIE_SECURE=True,
                  SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_NAME="__Host-guvet",
                  MAX_CONTENT_LENGTH=4096, PERMANENT_SESSION_LIFETIME=28800)
password_hash = Path(os.environ["GUVET_HASH"]).read_text().strip()
# One synchronous worker owns the revocable sessions.
sessions = OrderedDict()


@app.after_request
def headers(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Content-Security-Policy"] = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; img-src 'self' blob:; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.before_request
def csrf():
    if request.method == "POST":
        token = session.get("csrf")
        if not token or token != request.form.get("csrf"):
            abort(403)


@app.get("/")
def home():
    if sessions.get(session.get("sid"), 0) <= time.monotonic():
        return redirect("/login")
    return render_template("index.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method in ("GET", "HEAD"):
        session.setdefault("csrf", secrets.token_urlsafe())
        return render_template("login.html")
    valid = check_password_hash(password_hash, request.form.get("password", ""))
    if not valid or request.form.get("username") != "admin":
        return render_template("login.html", error=True), 401
    sessions.pop(session.get("sid"), None)
    session.clear()
    session.permanent = True
    session["csrf"] = secrets.token_urlsafe()
    session["sid"] = secrets.token_urlsafe()
    sessions[session["sid"]] = time.monotonic() + 28800
    if len(sessions) > 256:
        sessions.popitem(last=False)
    return redirect("/", 303)


@app.post("/logout")
def logout():
    sessions.pop(session.get("sid"), None)
    session.clear()
    return redirect("/login", 303)
