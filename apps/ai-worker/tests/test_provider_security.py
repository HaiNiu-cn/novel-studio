import asyncio
import socket

import pytest

from novel_worker.provider import _pin_public_provider_url, validate_provider_url


@pytest.mark.parametrize(
    "url",
    [
        "http://model.example/v1",
        "https://localhost/v1",
        "https://127.0.0.1/v1",
        "https://[::1]/v1",
    ],
)
def test_production_rejects_local_or_non_https_urls(monkeypatch, url):
    monkeypatch.setenv("NODE_ENV", "production")
    with pytest.raises(ValueError):
        asyncio.run(validate_provider_url(url))


def test_production_rejects_dns_that_resolves_to_private_ip(monkeypatch):
    monkeypatch.setenv("NODE_ENV", "production")
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *args, **kwargs: [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.8", 443))
        ],
    )
    with pytest.raises(ValueError, match="非公网 IP"):
        asyncio.run(validate_provider_url("https://model.example/v1"))


def test_production_rejects_mixed_public_and_private_dns_answers(monkeypatch):
    monkeypatch.setenv("NODE_ENV", "production")
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *args, **kwargs: [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.168.1.10", 443)),
        ],
    )
    with pytest.raises(ValueError, match="非公网 IP"):
        asyncio.run(validate_provider_url("https://model.example/v1"))


def test_production_pins_tcp_destination_but_preserves_host_and_sni(monkeypatch):
    monkeypatch.setenv("NODE_ENV", "production")
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *args, **kwargs: [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("1.1.1.1", 443)),
        ],
    )

    pinned, host_header, extensions = asyncio.run(
        _pin_public_provider_url("https://Model.Example:8443/v1")
    )

    assert pinned == "https://8.8.8.8:8443/v1"
    assert host_header == "model.example:8443"
    assert extensions == {"sni_hostname": b"model.example"}


def test_production_pins_ipv6_literal(monkeypatch):
    monkeypatch.setenv("NODE_ENV", "production")
    pinned, host_header, extensions = asyncio.run(
        _pin_public_provider_url("https://[2606:4700:4700::1111]/v1")
    )
    assert pinned == "https://[2606:4700:4700::1111]/v1"
    assert host_header == "[2606:4700:4700::1111]"
    assert extensions == {}


def test_development_allows_local_http_model(monkeypatch):
    monkeypatch.setenv("NODE_ENV", "development")
    assert (
        asyncio.run(validate_provider_url("http://127.0.0.1:11434/v1"))
        == "http://127.0.0.1:11434/v1"
    )
