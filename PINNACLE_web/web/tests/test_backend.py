"""Backend tests (run with:  python -m unittest tests.test_backend -v).
They use the Flask test client against the real API code. NOTE: the sandbox that wrote them had no RDKit/PyTorch, so a stand-in
fingerprint library was used there; run these tests on your own machine too (python -m unittest) to validate with real RDKit."""
import io, json, os, shutil, sys, tempfile, unittest, importlib.util
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.services import pinnacle_core as core                     # noqa: E402
from backend.services import prediction_service as ps                  # noqa: E402

CSV = os.environ.get("PINNACLE_TEST_CSV", "")        # optional: original CSV, used to train throw-away test models


def fake_pdb(n_res=40, seed=0):
    rng = np.random.default_rng(seed); lines, serial = [], 1
    for k in range(n_res):
        c = rng.normal(0, 7, 3)
        for nm, el in [("N", "N"), ("CA", "C"), ("C", "C"), ("O", "O"), ("CB", "C")]:
            p = c + rng.normal(0, 1.2, 3)
            lines.append(f"ATOM  {serial:5d} {nm:<4s} ALA A{k+1:4d}    {p[0]:8.3f}{p[1]:8.3f}{p[2]:8.3f}  1.00  0.00          {el:>2s}"); serial += 1
    return ("\n".join(lines) + "\nEND\n").encode()


def fake_sdf(shift=0.0, seed=1):
    rng = np.random.default_rng(seed); atoms = ["C", "C", "N", "O", "C", "C", "N", "C", "O", "C"]
    pos = rng.normal(0, 2, (10, 3)) + shift
    s = "lig\n  test\n\n" + f"{10:3d}{9:3d}  0  0  0  0  0  0  0  0999 V2000\n"
    for p, a in zip(pos, atoms):
        s += f"{p[0]:10.4f}{p[1]:10.4f}{p[2]:10.4f} {a:<3s} 0  0  0  0  0  0  0  0  0  0  0  0\n"
    for k in range(9):
        s += f"{k+1:3d}{k+2:3d}  1  0\n"
    return (s + "M  END\n$$$$\n").encode()


SEQ = "MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAQFEVV"


class BackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp())
        art = cls.tmp / "artifacts"
        shutil.copytree(ROOT / "artifacts", art)
        cls.csv_used = None
        if CSV and Path(CSV).exists():
            core.RF_PARAMS["n_estimators"] = 20            # tests check plumbing, not accuracy
            core.train_models(CSV, art / "trained_models", log=lambda m: None)
        # make the GNN look available without PyTorch (the GNN forward pass is NOT covered by these tests)
        cls._orig_find, cls._orig_pred, cls._orig_gnn = importlib.util.find_spec, core.predict_gnn, ps.PredictionService._gnn
        importlib.util.find_spec = lambda name, *a, **k: object() if name in ("torch", "torch_geometric") else cls._orig_find(name, *a, **k)
        core.predict_gnn = lambda gnn, graph: 7.25
        ps.PredictionService._gnn = lambda self: ("fake", 0.0, 1.0)
        from backend.app import create_app
        cls.app = create_app(art); cls.c = cls.app.test_client()

    @classmethod
    def tearDownClass(cls):
        importlib.util.find_spec, core.predict_gnn, ps.PredictionService._gnn = cls._orig_find, cls._orig_pred, cls._orig_gnn
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def j(self, r):
        return json.loads(r.get_data(as_text=True))

    # ---- health / models
    def test_health(self):
        r = self.c.get("/api/health"); d = self.j(r)
        self.assertEqual(r.status_code, 200); self.assertEqual(d["status"], "ok"); self.assertEqual(len(d["models"]), 3)

    def test_models_report_availability(self):
        d = self.j(self.c.get("/api/models")); ids = {m["id"]: m for m in d["models"]}
        self.assertTrue(ids["structure_gnn"]["available"])
        for m in d["models"]:
            if not m["available"]:
                self.assertIn("not yet available", m["unavailable_reason"])
        self.assertIn("IC50", d["target"]["definition"])

    # ---- ligand validation
    def test_validate_ligand_valid(self):
        d = self.j(self.c.post("/api/validate/ligand", json={"smiles": "CC(=O)Oc1ccccc1C(=O)O"}))
        self.assertTrue(d["valid"]); self.assertIn("molecular_weight", d["descriptors"]); self.assertIn("svg", d)

    def test_validate_ligand_invalid_and_empty(self):
        self.assertFalse(self.j(self.c.post("/api/validate/ligand", json={"smiles": "INVALID"}))["valid"])
        self.assertFalse(self.j(self.c.post("/api/validate/ligand", json={"smiles": "   "}))["valid"])
        self.assertFalse(self.j(self.c.post("/api/validate/ligand", json={"smiles": "C" * 700}))["valid"])
        self.assertEqual(self.c.post("/api/validate/ligand", json={}).status_code, 400)

    def test_ligand_salt_warning(self):
        d = self.j(self.c.post("/api/validate/ligand", json={"smiles": "CCO.Cl"}))
        self.assertTrue(any("fragments" in w for w in d["warnings"]))

    # ---- protein validation
    def test_validate_sequence(self):
        d = self.j(self.c.post("/api/validate/protein", json={"sequence": ">p1\n" + SEQ}))
        self.assertTrue(d["valid"]); self.assertEqual(d["length"], len(SEQ)); self.assertAlmostEqual(sum(d["composition"].values()), 1.0, places=3)

    def test_validate_sequence_problems(self):
        self.assertFalse(self.j(self.c.post("/api/validate/protein", json={"sequence": "ACD"}))["valid"])
        d = self.j(self.c.post("/api/validate/protein", json={"sequence": SEQ + "XXBZ"}))
        self.assertTrue(d["valid"]); self.assertTrue(d["unknown_symbols"]); self.assertTrue(d["warnings"])
        self.assertEqual(self.c.post("/api/validate/protein", json={}).status_code, 400)

    def test_validate_protein_files(self):
        r = self.c.post("/api/validate/protein", data={"file": (io.BytesIO(f">x\n{SEQ}\n".encode()), "p.fasta")}, content_type="multipart/form-data")
        self.assertTrue(self.j(r)["valid"])
        r = self.c.post("/api/validate/protein", data={"file": (io.BytesIO(fake_pdb()), "p.pdb")}, content_type="multipart/form-data")
        d = self.j(r); self.assertTrue(d["valid"]); self.assertEqual(d["kind"], "structure"); self.assertEqual(d["residues"], 40)
        r = self.c.post("/api/validate/protein", data={"file": (io.BytesIO(b"data_x\n_atom_site.id\n"), "p.cif")}, content_type="multipart/form-data")
        self.assertFalse(self.j(r)["valid"])
        r = self.c.post("/api/validate/protein", data={"file": (io.BytesIO(b"abc"), "p.exe")}, content_type="multipart/form-data")
        self.assertEqual(r.status_code, 415)

    # ---- prediction: errors first (do not need model files)
    def test_predict_errors(self):
        self.assertEqual(self.c.post("/api/predict", json={}).status_code, 400)
        self.assertEqual(self.c.post("/api/predict", json={"model_id": "nope"}).status_code, 400)
        r = self.c.post("/api/predict", json={"model_id": "ligand_rf", "smiles": "INVALID"})
        self.assertIn(r.status_code, (422, 503))

    def test_unavailable_model_is_refused(self):
        tm = Path(self.app.extensions["pinnacle_service"].dir)
        if not (tm / "ligand_rf.joblib").exists():
            r = self.c.post("/api/predict", json={"model_id": "ligand_rf", "smiles": "CCO"})
            self.assertEqual(r.status_code, 503); self.assertIn("not yet available", self.j(r)["error"]["message"])

    @unittest.skipUnless(CSV, "set PINNACLE_TEST_CSV to train throw-away RF models for the RF tests")
    def test_ligand_rf_prediction(self):
        r = self.c.post("/api/predict", json={"model_id": "ligand_rf", "smiles": "CC(=O)Oc1ccccc1C(=O)O"}); d = self.j(r)
        self.assertEqual(r.status_code, 200); v = d["prediction"]["value"]; self.assertTrue(np.isfinite(v)); self.assertTrue(-2 < v < 16)
        self.assertIn("version", d["model"]); self.assertIn("Protein sequence", d["explanation"]["information_not_used"])
        d2 = self.j(self.c.post("/api/predict", json={"model_id": "ligand_rf", "smiles": "CC(=O)Oc1ccccc1C(=O)O"}))
        self.assertEqual(v, d2["prediction"]["value"])                       # deterministic
        g = self.c.get("/api/prediction/" + d["prediction_id"]); self.assertEqual(g.status_code, 200)

    @unittest.skipUnless(CSV, "needs RF models")
    def test_ligand_only_warns_when_protein_given(self):
        d = self.j(self.c.post("/api/predict", json={"model_id": "ligand_rf", "smiles": "CCO", "sequence": SEQ}))
        self.assertTrue(any("LIGAND-ONLY" in w for w in d["warnings"]))

    @unittest.skipUnless(CSV, "needs RF models")
    def test_aac_model(self):
        r = self.c.post("/api/predict", json={"model_id": "ligand_aac_rf", "smiles": "CCO"})
        self.assertEqual(r.status_code, 422)                                 # sequence required, never silently ignored
        d = self.j(self.c.post("/api/predict", json={"model_id": "ligand_aac_rf", "smiles": "CCO", "sequence": SEQ}))
        self.assertEqual(d["protein"]["length"], len(SEQ))

    # ---- structure model (forward pass patched: only the plumbing is tested here)
    def test_structure_requires_both_files(self):
        r = self.c.post("/api/predict", data={"model_id": "structure_gnn", "protein_file": (io.BytesIO(fake_pdb()), "p.pdb")}, content_type="multipart/form-data")
        self.assertEqual(r.status_code, 422)

    def test_structure_prediction_plumbing(self):
        data = {"model_id": "structure_gnn", "protein_file": (io.BytesIO(fake_pdb()), "p.pdb"), "ligand_file": (io.BytesIO(fake_sdf()), "l.sdf")}
        r = self.c.post("/api/predict", data=data, content_type="multipart/form-data"); d = self.j(r)
        self.assertEqual(r.status_code, 200, d); self.assertEqual(d["prediction"]["value"], 7.25)
        self.assertGreater(d["pocket"]["pocket_residues_8A"], 0); self.assertIsNotNone(d["contacts"])
        self.assertIn("closest_heavy_atom_distance_A", d["contacts"])

    def test_structure_errors(self):
        far = {"model_id": "structure_gnn", "protein_file": (io.BytesIO(fake_pdb()), "p.pdb"), "ligand_file": (io.BytesIO(fake_sdf(shift=500)), "l.sdf")}
        self.assertEqual(self.c.post("/api/predict", data=far, content_type="multipart/form-data").status_code, 422)
        bad = {"model_id": "structure_gnn", "protein_file": (io.BytesIO(fake_pdb()), "p.pdb"), "ligand_file": (io.BytesIO(b"xx"), "l.txt")}
        self.assertEqual(self.c.post("/api/predict", data=bad, content_type="multipart/form-data").status_code, 422)

    # ---- metrics / methodology / misc
    def test_metrics_are_real_files(self):
        d = self.j(self.c.get("/api/metrics")); s = d["sections"]
        self.assertIn("structure_10seed", s); names = [r["Model"] for r in s["structure_10seed"]]
        self.assertIn("Full GNN", names); self.assertIn("Ligand-only RF", names)
        self.assertTrue(d["plots"]); self.assertEqual(d["missing_files"], [])

    def test_methodology(self):
        d = self.j(self.c.get("/api/methodology")); self.assertGreaterEqual(len(d["stages"]), 7)

    def test_unknown_endpoint_and_prediction(self):
        self.assertEqual(self.c.get("/api/nothing").status_code, 404)
        self.assertEqual(self.c.get("/api/prediction/abc").status_code, 404)

    def test_too_large_upload(self):
        big = io.BytesIO(b"A" * (50 * 1024 * 1024))
        r = self.c.post("/api/validate/protein", data={"file": (big, "x.fasta")}, content_type="multipart/form-data")
        self.assertEqual(r.status_code, 413)

    def test_static_frontend(self):
        if (ROOT / "frontend" / "index.html").exists():
            r = self.c.get("/"); self.assertEqual(r.status_code, 200); self.assertIn(b"PINNACLE", r.data)
            self.assertEqual(self.c.get("/artifacts/plots/gnn10_seed_spread.png").status_code, 200)
            self.assertEqual(self.c.get("/artifacts/plots/../models.json").status_code, 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)
