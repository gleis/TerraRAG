#!/usr/bin/env python3
"""Verify JWT read access and rejection controls against the local TLS fixture."""
import base64
import hashlib
import hmac
import json
import ssl
import sys
import time
import urllib.error
import urllib.request

BASE = "https://127.0.0.1:16333"
KEY = b"review-only-key-for-local-qdrant-32"
context = ssl.create_default_context(cafile=sys.argv[1])


def token(key=KEY, expiration=None):
    def encode(value):
        return base64.urlsafe_b64encode(json.dumps(value).encode()).rstrip(b"=")
    header = encode({"alg": "HS256", "typ": "JWT"})
    payload = encode({"access": "r", "exp": expiration or int(time.time()) + 300})
    content = header + b"." + payload
    signature = base64.urlsafe_b64encode(hmac.new(key, content, hashlib.sha256).digest()).rstrip(b"=")
    return (content + b"." + signature).decode()


def request(path, credential=None, data=None):
    headers = {"Content-Type": "application/json"}
    if credential:
        headers["Authorization"] = "Bearer " + credential
    req = urllib.request.Request(BASE + path, headers=headers,
        data=json.dumps(data).encode() if data is not None else None,
        method="PUT" if data is not None else "GET")
    try:
        with urllib.request.urlopen(req, context=context, timeout=10) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, None


status, result = request("/collections", token())
assert status == 200 and any(c["name"] == "persisted" for c in result["result"]["collections"]), (status, result)
for credential in (None, token(b"a-different-fixture-secret-32bytes"), token(expiration=int(time.time()) - 600)):
    assert request("/collections", credential)[0] in (401, 403)
assert request("/collections/must-not-be-created", token(), {"vectors": {"size": 2, "distance": "Cosine"}})[0] == 403
status, result = request("/collections", token())
assert status == 200 and all(c["name"] != "must-not-be-created" for c in result["result"]["collections"])
print("Qdrant JWT read access, signature, expiration and write denial controls passed")
