# -*- coding: utf-8 -*-
"""Тесты analysis/http.py: единый fetch без сети (подмена urlopen)."""

import urllib.error

import analysis.http as http


class _Resp:
    def __init__(self, payload: bytes):
        self._payload = payload

    def read(self):
        return self._payload

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def _no_sleep(monkeypatch):
    monkeypatch.setattr("analysis.http.time.sleep", lambda s: None)


def test_fetch_json_ok(monkeypatch):
    monkeypatch.setattr(
        "urllib.request.urlopen",
        lambda req, timeout=30: _Resp(b'{"a": 1}'),
    )
    assert http.fetch_json("http://x") == {"a": 1}


def test_fetch_json_retries_429_then_ok(monkeypatch):
    _no_sleep(monkeypatch)
    err = urllib.error.HTTPError("http://x", 429, "Too Many", {}, None)
    calls = {"n": 0}

    def fake(req, timeout=30):
        calls["n"] += 1
        if calls["n"] == 1:
            raise err
        return _Resp(b"[1, 2]")

    monkeypatch.setattr("urllib.request.urlopen", fake)
    assert http.fetch_json("http://x") == [1, 2]
    assert calls["n"] == 2


def test_fetch_json_no_retry_on_404(monkeypatch):
    calls = {"n": 0}

    def fake(req, timeout=30):
        calls["n"] += 1
        raise urllib.error.HTTPError("http://x", 404, "Not Found", {}, None)

    monkeypatch.setattr("urllib.request.urlopen", fake)
    assert http.fetch_json("http://x") is None
    assert calls["n"] == 1


def test_fetch_json_gives_up_on_network_error(monkeypatch):
    _no_sleep(monkeypatch)

    def fake(req, timeout=30):
        raise urllib.error.URLError("down")

    monkeypatch.setattr("urllib.request.urlopen", fake)
    assert http.fetch_json("http://x", retries=2) is None


def test_fetch_json_posts_payload_with_headers(monkeypatch):
    """POST (GraphQL): тело и дополнительные заголовки доходят до Request."""
    captured = {}

    def fake_urlopen(req, timeout=30):
        captured["data"] = req.data
        captured["auth"] = req.headers.get("Authorization")
        captured["ctype"] = req.headers.get("Content-type")
        return _Resp(b'{"data": {"ok": true}}')

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    result = http.fetch_json(
        "https://api.stratz.com/graphql",
        headers={"Authorization": "Bearer token"},
        payload={"query": "{ player { id } }", "variables": {"steamId": 1}},
    )
    assert result == {"data": {"ok": True}}
    assert b'"query"' in captured["data"]
    assert captured["auth"] == "Bearer token"
    assert captured["ctype"] == "application/json"


def test_fetch_json_get_has_no_body(monkeypatch):
    captured = {}

    def fake_urlopen(req, timeout=30):
        captured["data"] = req.data
        return _Resp(b"{}")

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    assert http.fetch_json("http://x") == {}
    assert captured["data"] is None
