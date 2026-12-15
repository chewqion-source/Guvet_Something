import tempfile
import os
from werkzeug.security import generate_password_hash

with tempfile.NamedTemporaryFile(mode="w") as f:
    f.write(generate_password_hash("trial"))
    f.flush()
    os.environ["GUVET_HASH"] = f.name
    from app import app, sessions

c = app.test_client()
assert c.get("/").location == "/login"
assert c.get("/index.html").status_code == 404
assert c.post("/login").status_code == 403
assert app.test_client().head("/login").status_code == 200
r = c.get("/login")
assert "Secure" in r.headers["Set-Cookie"] and "HttpOnly" in r.headers["Set-Cookie"]
with c.session_transaction() as s:
    data = dict(username="admin", password="incorrect", csrf=s["csrf"])
assert c.post("/login", data=data).status_code == 401
data["password"] = "trial"
assert c.post("/login", data=data).status_code == 303
assert b"/static/rank.js" in c.get("/").data
assert c.post("/logout").status_code == 403
cookie = c.get_cookie("__Host-guvet")
with c.session_transaction() as s:
    assert c.post("/logout", data=dict(csrf=s["csrf"])).status_code == 303
c.set_cookie(cookie.key, cookie.value)
assert c.get("/").location == "/login"
print("Authentication tests passed")
