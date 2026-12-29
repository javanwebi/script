#!/usr/bin/env python3
"""Read-only inspection of the Sepidyar Gateway Swagger document endpoints.

Fetches only the public Swagger JSON document; it does not authenticate, call
business endpoints, or submit/modify accounting records.
"""
import json
import re
import sys
import urllib.error
import urllib.request

BASE = "http://78.39.83.109:8585"
URL = BASE + "/swagger/v1/swagger.json"
TERMS = re.compile(r"pdf|print|report|document|file|download|quotation|invoice|returned", re.I)

def main():
    request = urllib.request.Request(URL, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            if response.status != 200:
                raise RuntimeError("SWAGGER_HTTP_" + str(response.status))
            raw = response.read(12 * 1024 * 1024 + 1)
    except (urllib.error.URLError, TimeoutError, RuntimeError) as exc:
        print("SWAGGER_FETCH_FAILED:", type(exc).__name__)
        return 2
    if len(raw) > 12 * 1024 * 1024:
        print("SWAGGER_TOO_LARGE")
        return 2
    try:
        spec = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError):
        print("SWAGGER_INVALID_JSON")
        return 2

    print("TITLE:", spec.get("info", {}).get("title"))
    print("VERSION:", spec.get("info", {}).get("version"))
    paths = spec.get("paths", {})
    found = 0
    for path, methods in sorted(paths.items()):
        for method, operation in methods.items():
            if method.lower() not in {"get", "post", "put", "patch", "delete"}:
                continue
            block = json.dumps(operation, ensure_ascii=False)
            if TERMS.search(path) or TERMS.search(block):
                found += 1
                summary = operation.get("summary") or operation.get("operationId") or ""
                print(f"{method.upper()} {path} | {summary[:180]}")
                params = operation.get("parameters") or []
                if params:
                    print("  parameters:", ", ".join(
                        str(p.get("name")) + ":" + str(p.get("in"))
                        for p in params if isinstance(p, dict)
                    ))
                body = operation.get("requestBody")
                if body:
                    print("  requestBody: present (schema not expanded)")
                responses = operation.get("responses") or {}
                print("  responses:", ",".join(sorted(responses.keys())))
    print("MATCHING_OPERATIONS:", found)
    print("NOTE: Swagger declarations are candidates only; they do not prove an endpoint works or is read-only.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
