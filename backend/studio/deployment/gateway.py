"""Generate listener-specific routing from the exhaustive public operation catalog."""

import json
import re
from collections import defaultdict
from urllib.parse import urlsplit

from studio.contracts.creative_workshop.creative_install_evidence import INSTALL_PATH
from studio.contracts.creative_workshop.creative_source_evidence import SOURCE_PATH
from studio.contracts.creative_workshop.creative_transport import CREATIVE_SOCKET_DIR
from studio.contracts.gateway.catalog import SERVICES

INTERNAL_MATCH = (
    "    @internal path /_internal /_internal/* /_native /_native/* /_bridge /_bridge/*"
)


def quoted(value):
    return json.dumps(value, ensure_ascii=True)


def service_upstream(service):
    host = "127.0.0.1" if service == "gateway" else service
    return host + ":8080"


def render_gateway(
    catalog,
    *,
    gateway_token,
    local_origin,
    public_origin,
    native_tokens=None,
    native_port=29090,
    control=False,
    audience="studio",
    creative_ingress=None,
    happier_studio_origin=None,
    happier_origin=None,
    addresses=None,
    local_only=False,
    local_port=None,
    creative_socket_directory=CREATIVE_SOCKET_DIR,
    public_loopback_port=None,
    development_frontend=None,
):
    if audience not in {"studio", "management"}:
        raise ValueError("Unknown gateway audience")
    origins = {"local": urlsplit(local_origin), "public": urlsplit(public_origin)}
    if (
        origins["local"].scheme != "http"
        or origins["local"].hostname != "127.0.0.1"
        or origins["public"].scheme != "https"
        or any(
            origin.path or origin.query or origin.fragment or origin.username or not origin.netloc
            for origin in origins.values()
        )
    ):
        raise ValueError("网关来源必须是精确的本机 HTTP 与公网 HTTPS 来源")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", gateway_token):
        raise ValueError("网关凭据格式无效")
    if creative_ingress is not None and (
        audience != "studio"
        or creative_ingress == gateway_token
        or not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", creative_ingress)
    ):
        raise ValueError("Creative 中介凭据格式无效")
    bridge_routes = {
        SOURCE_PATH: "/_bridge/creative/source-import",
        INSTALL_PATH: "/_bridge/creative/install",
    }

    def upstream(service):
        if addresses is not None:
            address = addresses[service]
            if not re.fullmatch(r"127\.0\.0\.1:[0-9]{4,5}", address):
                raise ValueError("本机网关只允许回环服务地址")
            return address
        return (
            "127.0.0.1:8080"
            if audience == "management" and service == "management"
            else service_upstream(service)
        )

    control_address = upstream("gateway" if audience == "studio" else "management")

    groups = defaultdict(list)
    for operation in catalog.operations:
        if audience == "studio" and (
            operation.path.startswith("/v1/platform/")
            or operation.service == "management"
            or operation.path.startswith("/v1/automation/access")
        ):
            continue
        if audience == "management" and not (
            operation.service == "management"
            or (
                operation.service == "identity"
                and operation.path.startswith(("/v1/platform/", "/v1/auth/", "/v1/account/"))
            )
            or (
                operation.service == "models"
                and (
                    operation.path.startswith(("/v1/platform/", "/v1/account/demo-services/"))
                    or (
                        operation.method == "GET"
                        and operation.path
                        in {"/v1/model-categories", "/v1/model-providers", "/v1/local-models"}
                    )
                )
            )
        ):
            continue
        if audience == "management" and operation.path in {
            "/v1/auth/register",
            "/v1/auth/local-login",
        }:
            continue
        if creative_ingress and operation.method == "POST" and operation.path in bridge_routes:
            groups[("creative", "POST", bridge_routes[operation.path])].append(operation)
        else:
            groups[(operation.service, operation.method, "")].append(operation)
    listeners = [("local", "http://:9000"), ("public", "http://:28081")]
    if local_only:
        if happier_origin or happier_studio_origin:
            raise ValueError("纯本机开发不装配 Happier HTTPS 入口")
        listeners = [("local", f"http://127.0.0.1:{local_port or origins['local'].port}")]
    if public_loopback_port is not None:
        if (
            not local_only
            or not isinstance(public_loopback_port, int)
            or not 1024 <= public_loopback_port <= 65535
            or public_loopback_port in {local_port or origins["local"].port, native_port}
        ):
            raise ValueError("开发公网监听必须使用独立回环端口")
        listeners.append(("public", f"http://:{public_loopback_port}"))
    if development_frontend is not None and (
        public_loopback_port is None
        or not re.fullmatch(r"127\.0\.0\.1:[0-9]{4,5}", development_frontend)
        or not 1024 <= int(development_frontend.split(":")[1]) <= 65535
    ):
        raise ValueError("开发前端必须通过专用公网监听转发到回环地址")
    tls = "    tls /run/fpl/happier-cert.pem /run/fpl/happier-key.pem"
    if happier_studio_origin or happier_origin:
        if audience != "studio" or not control:
            raise ValueError("本机 Happier 需要 Studio 控制网关")
        for value in (happier_studio_origin, happier_origin):
            if not value or not re.fullmatch(
                r"https://[a-zA-Z0-9.-]+[.]localhost:[0-9]{4,5}", value
            ):
                raise ValueError("Happier 需要两个精确的本机 HTTPS 来源")
        studio, happier = urlsplit(happier_studio_origin), urlsplit(happier_origin)
        if studio.hostname == happier.hostname or studio.port == happier.port:
            raise ValueError("Happier 与 Studio 必须使用不同的本机主机名和端口")
        origins["happier-local"] = studio
        listeners.append(("happier-local", "https://:3443"))
    result = [
        "{",
        "  admin off",
        "  auto_https off",
        "  log default {",
        "    format filter {",
        "      wrap json",
        "      fields {",
        "        request>headers delete",
        "        resp_headers delete",
        "      }",
        "    }",
        "  }",
        "}",
    ]
    for ingress, listener in listeners:
        live_frontend = development_frontend if ingress == "public" else None
        origin = origins[ingress]
        matcher = ingress.replace("-", "_")
        lines = [
            f"{listener} {{",
            *(["  bind 127.0.0.1"] if local_only else []),
            *([tls] if ingress == "happier-local" else []),
            "  route {",
            f"    @bad_host expression {{http.request.hostport}} != {quoted(origin.netloc)}",
            "    respond @bad_host 403",
            "    @bad_origin {",
            "      header Origin *",
            f"      not header Origin {quoted(origin.geturl())}",
            "    }",
            "    respond @bad_origin 403",
            "    request_header -X-Fpl-*",
            "    request_header -X-Forwarded-*",
            "    request_header -Forwarded",
            "    @probe path /health /ready",
            "    handle @probe {",
            '      header Content-Type "application/json"',
            '      respond "{\\"status\\":\\"ok\\",\\"service\\":\\"gateway\\"}" 200',
            "    }",
            INTERNAL_MATCH,
            "    respond @internal 404",
        ]
        if control:
            start = lines.index("    @probe path /health /ready")
            stop = lines.index(INTERNAL_MATCH)
            lines[start:stop] = [
                "    @probe path /health /ready /build.json",
                "    handle @probe {",
                f"      reverse_proxy {control_address} {{",
                "        header_up -Cookie",
                "        header_up -Authorization",
                "      }",
                "    }",
            ]
        if audience == "management":
            lines.extend(
                [
                    "    @management_internal path /management/_internal /management/_internal/*"
                    " /management/_native /management/_native/* /management/_bridge"
                    " /management/_bridge/*",
                    "    respond @management_internal 404",
                    "    handle /management/build.json {",
                    "      rewrite * /build.json",
                    "      header >Cache-Control no-store",
                    f"      reverse_proxy {control_address} {{",
                    "        header_up -Cookie",
                    "        header_up -Authorization",
                    "      }",
                    "    }",
                ]
            )
            if ingress == "public":
                lines.extend(
                    ["    @unprefixed_api path /v1 /v1/*", "    respond @unprefixed_api 404"]
                )
            lines.extend(
                [
                    "    @management_api path /management/v1 /management/v1/*",
                    "    uri @management_api strip_prefix /management",
                ]
            )
        if audience == "studio":
            lines.extend(
                [
                    "    @retired_agent {",
                    "      method GET HEAD",
                    "      path /agents /agents/* /apps/agent-workbench /apps/agent-workbench/*",
                    "    }",
                    "    redir @retired_agent /amadeus 302",
                ]
            )
            for index, operation in enumerate(catalog.websockets):
                name = f"{matcher}_socket_{index}"
                lines.extend(
                    [
                        f"    @{name} {{",
                        "      method GET",
                        f"      path {operation.path}",
                        "      header Upgrade websocket",
                        "    }",
                        f"    handle @{name} {{",
                        "      route {",
                        "        header >Cache-Control no-store",
                        f"        request_header X-Fpl-Gateway {quoted(gateway_token)}",
                        f"        request_header X-Fpl-Ingress {ingress}",
                        "        request_header X-Fpl-Client-Ip {remote_host}",
                        f"        request_header X-Fpl-Target-Service {operation.service}",
                        "        request_header X-Fpl-Request-Method GET",
                        "        request_header X-Fpl-Request-Uri {uri}",
                        "        request_header X-Fpl-Request-Protocol websocket",
                        f"        forward_auth {upstream('identity')} {{",
                        "          uri /_internal/v1/authorize",
                        "          header_up -Upgrade",
                        "          header_up -Connection",
                        "          header_up -Sec-WebSocket-*",
                        "          copy_headers X-Fpl-Context",
                        "        }",
                        f"        reverse_proxy {upstream(operation.service)} {{",
                        "          flush_interval -1",
                        "          header_up -Cookie",
                        "          header_up -Authorization",
                        "          header_up -X-Fpl-Gateway",
                        "          header_up -X-Fpl-Target-Service",
                        "          header_up -X-Fpl-Request-*",
                        "          header_up -X-Fpl-Ingress",
                        "          header_up -X-Fpl-Client-Ip",
                        "        }",
                        "      }",
                        "    }",
                    ]
                )
        for index, ((service, method, bridge_path), operations) in enumerate(
            sorted(groups.items())
        ):
            name = f"{matcher}_api_{index}"
            paths = "|".join(op.pattern().pattern[1:-1] for op in operations)
            lines.extend(
                [
                    f"    @{name} {{",
                    f"      method {method}",
                    f"      path_regexp {name} ^(?:{paths})$",
                    "    }",
                    f"    handle @{name} {{",
                    "      route {",
                    "        header >Cache-Control no-store",
                    f"        request_header X-Fpl-Gateway {quoted(gateway_token)}",
                    f"        request_header X-Fpl-Ingress {ingress}",
                    "        request_header X-Fpl-Client-Ip {remote_host}",
                ]
            )
            if service != "identity":
                lines.extend(
                    [
                        f"        request_header X-Fpl-Target-Service {service}",
                        "        request_header X-Fpl-Request-Method {method}",
                        "        request_header X-Fpl-Request-Uri {uri}",
                        f"        forward_auth {upstream('identity')} {{",
                        "          uri /_internal/v1/authorize",
                        "          copy_headers X-Fpl-Context",
                        "        }",
                    ]
                )
            if bridge_path:
                lines.append(f"        rewrite * {bridge_path}")
            destination = (
                f"unix/{creative_socket_directory}/creative.sock"
                if bridge_path
                else upstream(service)
            )
            lines.extend(
                [
                    f"        reverse_proxy {destination} {{",
                    "          flush_interval -1",
                ]
            )
            if bridge_path:
                lines.append(f"          header_up X-Fpl-Bridge-Ingress {quoted(creative_ingress)}")
            if service != "identity":
                lines.extend(
                    [
                        "          header_up -Cookie",
                        "          header_up -Authorization",
                        "          header_up -X-Fpl-Gateway",
                        "          header_up -X-Fpl-Target-Service",
                        "          header_up -X-Fpl-Request-*",
                        "          header_up -X-Fpl-Ingress",
                        "          header_up -X-Fpl-Client-Ip",
                    ]
                )
            lines.extend(["        }", "      }", "    }"])
        lines.extend(
            [
                "    @unknown_api path /v1 /v1/*",
                "    handle @unknown_api {",
                "      header >Cache-Control no-store",
                "      respond 404",
                "    }",
            ]
        )
        for service in sorted(SERVICES, key=lambda unit: unit.id == "portal"):
            if (audience == "studio" and service.id == "management") or (
                audience == "management" and service.id != "management"
            ):
                continue
            paths = [f"/_apps/{service.id}/*"]
            if audience == "management" and not live_frontend:
                paths.append("/")
            for root in () if live_frontend else service.page_roots:
                paths.append(root)
                if root not in {"/", "/apps"} and not root.endswith(".html"):
                    paths.append(root + "/*")
            if not service.page_roots:
                continue
            name = f"{matcher}_page_{service.id}"
            lines.extend(
                [
                    f"    @{name} path " + " ".join(paths),
                    f"    handle @{name} {{",
                    f"      reverse_proxy {upstream(service.id)} {{",
                    "        header_up -Cookie",
                    "        header_up -Authorization",
                    "      }",
                    "    }",
                ]
            )
        if live_frontend:
            lines.extend(
                [
                    "    handle {",
                    "      header >Cache-Control no-store",
                    f"      reverse_proxy {live_frontend} {{",
                    "        flush_interval -1",
                    "        header_up -Cookie",
                    "        header_up -Authorization",
                    "      }",
                    "    }",
                ]
            )
        else:
            lines.append("    respond 404")
        lines.extend(["  }", "}"])
        result.extend(lines)
    if happier_origin:
        result.extend(
            [
                "https://:3444 {",
                tls,
                "  route {",
                f"    @bad_host expression {{http.request.hostport}} != {quoted(happier.netloc)}",
                "    respond @bad_host 403",
                "    request_header -X-Fpl-*",
                "    request_header -X-Forwarded-*",
                "    request_header -Forwarded",
                "    reverse_proxy 127.0.0.1:8080 {",
                "      flush_interval -1",
                "    }",
                "  }",
                "}",
            ]
        )
    if native_tokens:
        result.extend(
            [
                f"http://127.0.0.1:{native_port} {{" if local_only else "http://:29090 {",
                *(["  bind 127.0.0.1"] if local_only else []),
                "  route {",
                f'    @host expression {{http.request.hostport}} != "127.0.0.1:{native_port}"',
                "    respond @host 403",
                "    @browser header Origin *",
                "    respond @browser 403",
                "    request_header -X-Fpl-*",
                "    request_header -Cookie",
                "    request_header -X-Forwarded-*",
                "    request_header -Forwarded",
            ]
        )
        for service, token in sorted(native_tokens.items()):
            if service not in {
                "agent-runtime",
                "amadeus",
                "management",
                "models",
                "integrations",
                "interview",
                "remote",
                "tools",
            } or not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", token):
                raise ValueError("原生通道服务或凭据无效")
            result.extend(
                [
                    f"    handle /{service}/_native/* {{",
                    "      route {",
                    f"        uri strip_prefix /{service}",
                    f"        request_header X-Fpl-Native-Ingress {quoted(token)}",
                    f"        reverse_proxy {upstream(service)} {{",
                    "          flush_interval -1",
                    "        }",
                    "      }",
                    "    }",
                ]
            )
        result.extend(["    respond 404", "  }", "}"])
    return "\n".join(result) + "\n"
