"""PINNACLE web service: REST API + static frontend. Run locally:  python run_local.py   |   production: gunicorn backend.app:app"""
import datetime, logging, os
from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory, abort
from werkzeug.exceptions import HTTPException

from .services.errors import ApiError
from .services import preprocessing as prep, metrics_service
from .services.methodology import methodology as methodology_data
from .services.prediction_service import PredictionService, TARGET

BASE = Path(__file__).resolve().parent.parent
APP_VERSION = "1.0.0"
log = logging.getLogger("pinnacle")
MAX_PROTEIN_BYTES, MAX_LIGAND_BYTES = 30 * 1024 * 1024, 10 * 1024 * 1024


def _read_file(field, limit):
    f = request.files.get(field)
    if f is None or not f.filename:
        return None, None
    data = f.read(limit + 1)
    if len(data) > limit:
        raise ApiError(413, "file_too_large", f"'{field}' is larger than {limit // (1024 * 1024)} MB.")
    return data, os.path.basename(f.filename)


def _body():
    """Accept JSON or form data."""
    if request.is_json:
        d = request.get_json(silent=True)
        if not isinstance(d, dict):
            raise ApiError(400, "bad_request", "Invalid JSON body.")
        return d
    return request.form.to_dict()


def create_app(artifacts_dir=None):
    art = Path(artifacts_dir or os.environ.get("PINNACLE_ARTIFACTS", BASE / "artifacts"))
    front = BASE / "frontend"
    app = Flask(__name__, static_folder=None)
    app.config["MAX_CONTENT_LENGTH"] = 45 * 1024 * 1024
    metrics = metrics_service.load_all(art / "metrics", art / "plots")
    service = PredictionService(art, metrics_service.reference_performance(metrics["sections"]))
    app.extensions["pinnacle_service"] = service

    @app.after_request
    def headers(resp):
        resp.headers["X-Content-Type-Options"] = "nosniff"
        origins = os.environ.get("PINNACLE_CORS_ORIGINS")
        if origins:
            resp.headers["Access-Control-Allow-Origin"] = origins
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
        if request.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.errorhandler(ApiError)
    def api_error(e):
        return jsonify({"error": {"code": e.code, "message": e.message}}), e.status

    @app.errorhandler(HTTPException)
    def http_error(e):
        if request.path.startswith("/api/"):
            code = {413: "payload_too_large", 404: "not_found", 405: "method_not_allowed"}.get(e.code, "http_error")
            msg = "Upload is too large." if e.code == 413 else e.description
            return jsonify({"error": {"code": code, "message": msg}}), e.code
        return e

    @app.errorhandler(Exception)
    def unexpected(e):
        log.exception("unexpected error")
        return jsonify({"error": {"code": "internal_error", "message": "The server could not process this request."}}), 500

    # ------------------------------------------------------------------ API
    @app.get("/api/health")
    def health():
        models = service.describe()
        return jsonify({"status": "ok", "app_version": APP_VERSION, "time_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                        "models": [{"id": m["id"], "available": m["available"], "version": m["version"]} for m in models],
                        "inference_modes": [m["kind"] for m in models if m["available"]],
                        "metrics_files_missing": metrics["missing_files"]})

    @app.get("/api/models")
    def models():
        return jsonify({"models": service.describe(), "target": TARGET})

    @app.post("/api/validate/ligand")
    def validate_ligand():
        d = _body()
        if "smiles" not in d:
            raise ApiError(400, "missing_field", "Field 'smiles' is required.")
        return jsonify(prep.validate_smiles(d["smiles"]))

    @app.post("/api/validate/protein")
    def validate_protein():
        data, name = _read_file("file", MAX_PROTEIN_BYTES)
        if data is not None:
            low = name.lower()
            if low.endswith((".pdb", ".cif", ".mmcif")):
                r = prep.validate_structure(data, name); r["kind"] = "structure"
                return jsonify(r)
            if low.endswith((".fasta", ".fa", ".faa", ".txt")):
                r = prep.validate_protein_sequence(data.decode("utf-8", "ignore")); r["kind"] = "sequence"
                return jsonify(r)
            raise ApiError(415, "unsupported_file_type", "Supported protein files: FASTA (.fasta/.fa/.faa/.txt) or PDB (.pdb).")
        d = _body()
        if "sequence" not in d:
            raise ApiError(400, "missing_field", "Provide a 'sequence' or upload a 'file'.")
        r = prep.validate_protein_sequence(d["sequence"]); r["kind"] = "sequence"
        return jsonify(r)

    @app.post("/api/validate/ligand-structure")
    def validate_ligand_structure():
        data, name = _read_file("file", MAX_LIGAND_BYTES)
        if data is None:
            raise ApiError(400, "missing_field", "Upload a ligand file in field 'file'.")
        return jsonify(prep.validate_ligand_structure(data, name))

    @app.post("/api/predict")
    def predict():
        d = _body()
        model_id = (d.get("model_id") or "").strip()
        if not model_id:
            raise ApiError(400, "missing_field", "Field 'model_id' is required.")
        payload = {"smiles": d.get("smiles"), "sequence": d.get("sequence") or d.get("protein_sequence")}
        pb, pn = _read_file("protein_file", MAX_PROTEIN_BYTES)
        lb, ln = _read_file("ligand_file", MAX_LIGAND_BYTES)
        if pb is not None:
            low = pn.lower()
            if low.endswith((".fasta", ".fa", ".faa", ".txt")):
                payload["sequence"] = pb.decode("utf-8", "ignore"); pb = None
            else:
                payload.update(protein_bytes=pb, protein_name=pn)
        if lb is not None:
            payload.update(ligand_bytes=lb, ligand_name=ln)
        return jsonify(service.predict(model_id, payload))

    @app.get("/api/prediction/<pid>")
    def get_prediction(pid):
        r = service.store.get(pid)
        if r is None:
            raise ApiError(404, "not_found", "Prediction not found (predictions are kept in memory and are lost when the server restarts).")
        return jsonify(r)

    @app.get("/api/metrics")
    def get_metrics():
        return jsonify(metrics)

    @app.get("/api/methodology")
    def get_methodology():
        return jsonify(methodology_data())

    @app.route("/api/<path:rest>", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
    def api_404(rest):
        raise ApiError(404, "not_found", "Unknown API endpoint.")

    # ------------------------------------------------------------------ static frontend
    @app.get("/artifacts/plots/<path:name>")
    def plots(name):
        if not name.lower().endswith(".png"):
            abort(404)
        return send_from_directory(art / "plots", name)

    @app.get("/")
    def index():
        return send_from_directory(front, "index.html")

    @app.get("/<path:path>")
    def static_files(path):
        return send_from_directory(front, path)

    return app


app = create_app()
