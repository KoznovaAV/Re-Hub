"""Check login and access rules through the frontend proxy on a test stack."""

import json
import os
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def check(base, password):
    def call(path, status, *, data=None, cookie=None, headers=None, method=None):
        headers = {"Content-Type": "application/json", **(headers or {})}
        if cookie:
            headers["Cookie"] = cookie
        request = Request(
            base + "/api/v1" + path,
            data=json.dumps(data).encode() if data is not None else None,
            headers=headers,
            method=method,
        )
        try:
            response = urlopen(request, timeout=10)
        except HTTPError as error:
            response = error
        with response:
            if response.code != status:
                raise AssertionError(f"{path}: expected {status}, got {response.code}")
            return response.headers, json.loads(response.read())

    forged = {"X-Role": "admin", "X-User-Id": "00000000-0000-0000-0000-000000000001"}
    login = {"username": "operator-a", "password": password}
    call("/workspace", 401, headers=forged)
    call("/session/login", 401, data={**login, "password": ""})
    call("/session/login", 403, data=login, headers={"Origin": "https://example.test"})
    headers, _ = call("/session/login", 200, data=login, headers={"Origin": base, "Sec-Fetch-Site": "same-origin"})
    raw_cookie = headers["Set-Cookie"]
    assert "HttpOnly" in raw_cookie and "SameSite=Strict" in raw_cookie
    cookie = raw_cookie.split(";", 1)[0]
    _, identity = call("/session", 200, cookie=cookie, headers=forged)
    assert identity["role"] == "operator" and identity["username"] == "operator-a"
    call("/call-list?period=2026Q3", 403, cookie=cookie, headers=forged)
    call("/session/logout", 200, cookie=cookie, method="POST")
    call("/session", 401, cookie=cookie)
    print("Session checks passed")


if __name__ == "__main__":
    check(os.environ.get("QA_BACKEND", "http://127.0.0.1:3000").rstrip("/"), os.environ["QA_SESSION_PASSWORD"])
