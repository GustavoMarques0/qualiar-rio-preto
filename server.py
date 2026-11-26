"""Servidor local do QualiAr Rio Preto.

Executar com: python server.py
O navegador consulta a estação da CETESB e a previsão da Open-Meteo por REST.
As rotas locais abaixo atuam como proxy/cache quando a rede do servidor permite.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse, parse_qs
from urllib.request import Request, urlopen
import json
import logging
import os
import time

ROOT = Path(__file__).resolve().parent / "app"
HOST = os.environ.get("QUALIAR_HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8000"))
CACHE_SECONDS = 300
STATION = "São José do Rio Preto"
CETESB_ROOT = "https://servicos.cetesb.sp.gov.br/arcgis/rest/services/QUALAR/CETESB_QUALAR/MapServer"
OPEN_METEO_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
POLLUTANT_LAYERS = {"pm25": 2, "pm10": 1, "ozone": 4, "no2": 3, "co": 0, "so2": 5}
MODEL_QUERY = {
    "latitude": "-20.8197",
    "longitude": "-49.3794",
    "hourly": "pm2_5,pm10,ozone,nitrogen_dioxide,carbon_monoxide,sulphur_dioxide",
    "past_hours": "48",
    "forecast_hours": "24",
    "domains": "cams_global",
    "timezone": "America/Sao_Paulo",
}
_cache = {}


def request_json(url, timeout=8):
    request = Request(url, headers={"User-Agent": "QualiAr-Rio-Preto/2.0 (educational project)"})
    with urlopen(request, timeout=timeout) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if isinstance(payload, dict) and (payload.get("error") or "features" in payload and payload.get("error")):
        raise ValueError(str(payload.get("error")))
    return payload


def fetch_cetesb_layer(layer_id):
    query = urlencode({
        "where": f"STATNM='{STATION}'",
        "outFields": "*",
        "returnGeometry": "false",
        "f": "json",
    })
    return request_json(f"{CETESB_ROOT}/{layer_id}/query?{query}")


def normalize_layer(payload):
    features = payload.get("features") or []
    if not features:
        return []
    attributes = features[0].get("attributes") or {}
    series = []
    for slot in range(1, 49):
        timestamp = attributes.get(f"TM{slot}")
        raw = attributes.get(f"M{slot}")
        try:
            timestamp = int(timestamp)
        except (TypeError, ValueError):
            continue
        try:
            value = float(raw) if raw is not None else None
        except (TypeError, ValueError):
            value = None
        series.append({"time": timestamp, "value": value})
    return sorted(series, key=lambda item: item["time"])


def fetch_cetesb():
    series = {}
    failures = 0
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = {pool.submit(fetch_cetesb_layer, layer_id): key for key, layer_id in POLLUTANT_LAYERS.items()}
        for future in as_completed(futures):
            key = futures[future]
            try:
                series[key] = normalize_layer(future.result())
            except (HTTPError, URLError, TimeoutError, ValueError, OSError, json.JSONDecodeError) as exc:
                failures += 1
                logging.info("CETESB layer %s indisponível: %s", key, exc)
                series[key] = []
    if failures == len(POLLUTANT_LAYERS):
        raise URLError("Não foi possível consultar as camadas da CETESB.")
    return {
        "provider": "CETESB / QUALAR",
        "station": STATION,
        "retrieved_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "series": series,
    }


def fetch_open_meteo():
    query = urlencode(MODEL_QUERY)
    payload = request_json(f"{OPEN_METEO_URL}?{query}", timeout=10)
    if not payload.get("hourly", {}).get("time"):
        raise ValueError("A Open-Meteo não retornou a série horária esperada.")
    return payload


def cached_fetch(name, fetcher, force=False):
    now = time.monotonic()
    cached = _cache.get(name)
    if cached and not force and now - cached[0] < CACHE_SECONDS:
        return cached[1]
    payload = fetcher()
    _cache[name] = (now, payload)
    return payload


class AppHandler(SimpleHTTPRequestHandler):
    """Entrega arquivos da PWA e respostas JSON dos provedores públicos."""

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        parsed = urlparse(self.path)
        force = parse_qs(parsed.query).get("refresh") == ["1"]
        if parsed.path == "/api/health":
            self.send_json(200, {"status": "ok", "app": "QualiAr Rio Preto"})
            return
        if parsed.path == "/api/cetesb":
            self.serve_source("cetesb", fetch_cetesb, force)
            return
        if parsed.path == "/api/forecast":
            self.serve_source("forecast", fetch_open_meteo, force)
            return
        super().do_GET()

    def serve_source(self, name, fetcher, force):
        try:
            self.send_json(200, cached_fetch(name, fetcher, force))
        except (HTTPError, URLError, TimeoutError, ValueError, OSError, json.JSONDecodeError) as exc:
            logging.warning("Falha na fonte %s: %s", name, exc)
            self.send_json(502, {
                "error": f"Não foi possível consultar {name} pelo servidor local.",
                "detail": "O navegador tentará a consulta direta à fonte pública.",
            })

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        logging.info("%s - %s", self.address_string(), fmt % args)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    server = ThreadingHTTPServer((HOST, PORT), AppHandler)
    print(f"QualiAr Rio Preto disponível em http://localhost:{PORT}")
    print("Fontes: CETESB/QUALAR (medição) e Open-Meteo/CAMS (estimativa e previsão).")
    print("Pressione Ctrl+C para encerrar.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor encerrado.")
    finally:
        server.server_close()
