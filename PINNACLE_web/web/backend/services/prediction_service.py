"""Model registry + inference. Only models whose real artifacts exist can be used. No fabricated outputs, ever."""
import datetime, importlib.util, json, threading, uuid
from collections import OrderedDict
from pathlib import Path
from .errors import ApiError
from . import pinnacle_core as core
from . import preprocessing as prep

TARGET = {
    "name": "-log10(K)",
    "definition": ("Negative base-10 logarithm of a binding constant K in molar units, as in PDBbind's '-logKd/Ki' field. K can be a Kd, a Ki or an "
                   "IC50-derived value (about 43 % of the training labels are IC50-derived), so this is NOT a pure pKd."),
    "higher_means": "tighter measured binding",
    "verification": "The target in our CSV equals PDBbind's own -logKd/Ki for all 13,525 cohort complexes (0 differences).",
}
LIMITATIONS = [
    "Research prototype trained on public PDBbind v2020 complexes; it is not validated for real drug-discovery decisions.",
    "A prediction is not experimental evidence; typical test errors are about 1.4-1.6 units of -log10(K) (see the reference performance).",
    "The training labels mix Kd, Ki and IC50-derived values from different laboratories.",
    "Reliability falls for ligands/proteins that are dissimilar to the training data (applicability warnings are shown when detected).",
]
SPECS = OrderedDict([
    ("ligand_rf", {"name": "Ligand-only Random Forest", "inputs": ["smiles"], "kind": "ligand-only",
                   "description": "Random Forest on a 2,048-bit Morgan fingerprint of the ligand. It never sees the protein, so it gives the same answer for any protein.",
                   "files": ["ligand_rf.joblib", "ligand_train_fps.npz"]}),
    ("ligand_aac_rf", {"name": "Ligand + protein-composition Random Forest", "inputs": ["smiles", "protein_sequence"], "kind": "sequence-based",
                       "description": "Random Forest on the ligand fingerprint plus the 20 amino-acid fractions of the whole protein sequence (a coarse, global protein descriptor; it contains no pocket or 3D information).",
                       "files": ["ligand_aac_rf.joblib", "ligand_train_fps.npz"]}),
    ("structure_gnn", {"name": "Structure-aware graph neural network", "inputs": ["protein_structure", "ligand_structure"], "kind": "structure-based",
                       "description": "GINEConv graph network on the 8 Å binding-pocket atom graph of the protein-ligand complex. Needs a protein PDB file and the ligand pose (SDF/MOL2).",
                       "files": ["gnn_full_seed42.pt"]}),
])


class PredictionService:
    def __init__(self, artifacts_dir, reference=None):
        self.dir = Path(artifacts_dir) / "trained_models"
        self.reference = reference or {}
        self._cache, self._lock = {}, threading.Lock()
        self.store = OrderedDict()                 # prediction_id -> result (in memory, resets on restart)
        self.ranges = core.applicability_ranges(self.dir / "applicability.json")
        try:
            self.meta = json.loads((self.dir / "models_meta.json").read_text())
        except Exception:
            self.meta = {}

    # ---- availability ----
    def availability(self, mid):
        spec = SPECS[mid]
        missing = [f for f in spec["files"] if not (self.dir / f).exists()]
        if missing:
            return False, "Coming soon - model not yet available (artifact not deployed)."
        if mid == "structure_gnn" and (importlib.util.find_spec("torch") is None or importlib.util.find_spec("torch_geometric") is None):
            return False, "Unavailable: PyTorch / PyTorch Geometric are not installed on this server."
        return True, ""

    def version(self, mid):
        if mid == "structure_gnn":
            return "gnn-v1 | GINEConv x3, hidden 128 | seed 42 | trained on the 2,500-complex PDBbind v2020 3D cohort"
        m = self.meta
        return f"rf-v1 | 250 trees | trained on {m.get('n_train', 'n/a')} official-training complexes | scikit-learn {m.get('sklearn', 'n/a')}"

    def describe(self):
        out = []
        for mid, spec in SPECS.items():
            ok, reason = self.availability(mid)
            out.append({"id": mid, "name": spec["name"], "kind": spec["kind"], "description": spec["description"], "required_inputs": spec["inputs"],
                        "available": ok, "unavailable_reason": reason, "version": self.version(mid) if ok else None, "reference_performance": self.reference.get(mid)})
        return out

    def loaded(self):
        return [m["id"] for m in self.describe() if m["available"]]

    # ---- lazy loading ----
    def _get(self, key, loader):
        with self._lock:
            if key not in self._cache:
                self._cache[key] = loader()
            return self._cache[key]

    def _rf(self, fname):
        import joblib
        return self._get(fname, lambda: joblib.load(self.dir / fname))

    def _train_fps(self):
        return self._get("fps", lambda: core.load_train_fingerprints(self.dir / "ligand_train_fps.npz"))

    def _gnn(self):
        return self._get("gnn", lambda: core.load_gnn(self.dir / "gnn_full_seed42.pt"))

    # ---- helpers ----
    def _similarity_note(self, sim):
        if sim >= 0.7:
            lvl, msg = "high", "Close analogues of this ligand exist in the training data (max Tanimoto similarity >= 0.7)."
        elif sim >= 0.5:
            lvl, msg = "moderate", "Moderately similar ligands exist in the training data (0.5-0.7)."
        elif sim >= 0.3:
            lvl, msg = "low", "Few similar ligands exist in the training data (0.3-0.5); interpret with caution."
        else:
            lvl, msg = "very_low", "No similar ligands in the training data (< 0.3): this is an extrapolation and likely unreliable."
        return {"max_tanimoto_to_training_ligands": round(sim, 3), "level": lvl, "message": msg,
                "note": "In our evaluation, test ligands with closer training analogues were predicted better (see the Performance page)."}

    def _size_warnings(self, vals):
        msgs = []
        for key, v in vals.items():
            r = self.ranges.get(key)
            if r and (v < r["p01"] or v > r["p99"]):
                msgs.append(f"{key.replace('_', ' ')} = {v} is outside the range seen in the modelled complexes ({r['p01']:.0f}-{r['p99']:.0f}, 1st-99th percentile).")
        return msgs

    # ---- prediction ----
    def predict(self, model_id, data):
        if model_id not in SPECS:
            raise ApiError(400, "unknown_model", f"Unknown model '{model_id}'.")
        ok, reason = self.availability(model_id)
        if not ok:
            raise ApiError(503, "model_unavailable", reason)
        spec = SPECS[model_id]
        warnings, descriptors, used, not_used, extra = [], None, [], [], {}
        t = {"explain_extra": []}

        if model_id in ("ligand_rf", "ligand_aac_rf"):
            v = prep.validate_smiles(data.get("smiles"), with_image=False)
            if not v["valid"]:
                raise ApiError(422, "invalid_smiles", v["message"])
            warnings += v["warnings"]; descriptors = v["descriptors"]
            bits = core.morgan_bits(v["canonical_smiles"])
            if bits is None:
                raise ApiError(422, "invalid_smiles", "Fingerprint could not be computed for this molecule.")
            sim = core.max_tanimoto(bits, self._train_fps())
            warnings += self._size_warnings({"n_ligand_atoms": v["heavy_atoms"]})
            if model_id == "ligand_rf":
                value, sd = core.forest_predict(self._rf("ligand_rf.joblib"), bits.astype("float32").reshape(1, -1))
                used = ["Ligand SMILES (2,048-bit Morgan fingerprint, radius 2)"]
                not_used = ["Protein sequence", "Protein 3D structure", "Binding pocket"]
                if (data.get("sequence") or "").strip():
                    warnings.append("A protein sequence was provided but this model ignores it: the prediction is LIGAND-ONLY.")
            else:
                if not (data.get("sequence") or "").strip():
                    raise ApiError(422, "missing_input", "This model requires a protein sequence in addition to the ligand SMILES.")
                pv = prep.validate_protein_sequence(data["sequence"])
                if not pv["valid"]:
                    raise ApiError(422, "invalid_sequence", pv["message"])
                warnings += pv["warnings"]
                x = core.ligand_aac_features(bits, core.sequence_to_aac(pv["sequence_clean"]))
                value, sd = core.forest_predict(self._rf("ligand_aac_rf.joblib"), x)
                used = ["Ligand SMILES (2,048-bit Morgan fingerprint)", "Protein sequence reduced to 20 amino-acid fractions"]
                not_used = ["Protein 3D structure", "Binding pocket", "Residue order / sequence motifs"]
                extra["protein"] = {"length": pv["length"], "n_chains": pv["n_chains"], "composition": pv["composition"]}
            applicability = self._similarity_note(sim)
            uncertainty = {"tree_spread_sd": round(sd, 3), "note": "Spread across the 250 individual trees: a rough indicator, NOT a calibrated confidence interval."}
            ligand_smiles = v["canonical_smiles"]

        else:                                   # structure_gnn
            if not data.get("protein_bytes") or not data.get("ligand_bytes"):
                raise ApiError(422, "missing_input", "This model requires BOTH a protein structure (.pdb) and a ligand pose (.sdf/.mol2).")
            pv = prep.validate_structure(data["protein_bytes"], data.get("protein_name"))
            if not pv["valid"]:
                raise ApiError(422, "invalid_structure", pv["message"])
            lv = prep.validate_ligand_structure(data["ligand_bytes"], data.get("ligand_name"))
            if not lv["valid"]:
                raise ApiError(422, "invalid_ligand_structure", lv["message"])
            try:
                graph, ligand_smiles = core.graph_from_bytes(data["protein_bytes"], data["ligand_bytes"], data.get("ligand_name"))
            except core.StructureError as e:
                raise ApiError(422, "structure_error", f"Could not build the pocket graph: {e}")
            value = core.predict_gnn(self._gnn(), graph)
            warnings += pv["warnings"] + lv["warnings"]
            warnings += self._size_warnings({"n_ligand_atoms": graph["n_lig"], "n_pocket_atoms": graph["n_prot"], "n_pocket_residues": graph["n_res"]})
            try:
                extra["contacts"] = core.structure_contacts(data["protein_bytes"], data["ligand_bytes"], data.get("ligand_name"))
            except Exception:
                extra["contacts"] = None
            extra["pocket"] = {"ligand_heavy_atoms": graph["n_lig"], "pocket_residues_8A": graph["n_res"], "pocket_atoms": graph["n_prot"], "graph_edges": int(graph["edge_index"].shape[1]),
                               "ligand_read_as": graph["ligand_source"]}
            used = ["Protein pocket atoms (residues with an atom within 8 Å of the ligand)", "Ligand pose (3D atom coordinates)", "Inter-atomic distances (4.5 Å contact graph)"]
            not_used = ["Protein sequence beyond the pocket", "Residues outside the 8 Å pocket", "Water molecules, ions-as-ligands, hydrogens"]
            applicability = {"message": "Graph size is compared with the 2,500 modelled complexes; see warnings.", "level": "size_check"}
            uncertainty = {"note": "No calibrated uncertainty is available for the GNN. Over 10 training seeds the test RMSE varied by about ±0.03 (see the Performance page)."}
            if ligand_smiles:
                v = prep.validate_smiles(ligand_smiles, with_image=False)
                descriptors = v.get("descriptors") if v["valid"] else None
                if self.availability("ligand_rf")[0] and v["valid"]:
                    bits = core.morgan_bits(v["canonical_smiles"])
                    if bits is not None:
                        rfv, _ = core.forest_predict(self._rf("ligand_rf.joblib"), bits.astype("float32").reshape(1, -1))
                        extra["comparison"] = {"model": "Ligand-only Random Forest", "value": round(rfv, 3),
                                               "note": "Same ligand, protein ignored. Over 10 seeds the GNN had a slightly lower average error than the ligand-only model, with equal correlation."}

        pid = uuid.uuid4().hex[:12]
        result = {
            "prediction_id": pid, "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
            "model": {"id": model_id, "name": spec["name"], "kind": spec["kind"], "version": self.version(model_id)},
            "prediction": {"value": round(value, 3), "target": TARGET, "approx_equivalent_nM_if_dissociation_constant": float(f"{10 ** (9 - value):.4g}")},
            "input_validation": {"status": "valid", "ligand_smiles": ligand_smiles},
            "descriptors": descriptors, "applicability": applicability, "uncertainty": uncertainty, "warnings": warnings,
            "explanation": {"information_used": used, "information_not_used": not_used, "model_description": spec["description"], "limitations": LIMITATIONS,
                            "no_feature_importance": "No per-feature importance or causal explanation was computed for this prediction."},
            "reference_performance": self.reference.get(model_id), **extra}
        self.store[pid] = result
        while len(self.store) > 200:
            self.store.popitem(last=False)
        return result
