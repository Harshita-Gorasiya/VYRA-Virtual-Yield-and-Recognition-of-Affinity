"""
Self-test: the app's pipeline must reproduce the notebook's predictions.

For the first N test complexes of the 10-seed run it
  1. builds the pocket graph from your local PDBbind folder (app code),
  2. predicts with the shipped GNN checkpoint (seed 42),
  3. compares with the prediction stored by the notebook (results/gnn_10seed/seed_results/gnn_seed_42.npz).

Usage:
  python scripts/selftest.py --pdbbind-dir D:/PDBbind_v2020 --n 5
Expected: differences below ~0.05 (small RDKit/CPU version effects are possible); the script prints PASS or FAIL.
"""
import argparse, sys
from pathlib import Path
import numpy as np, pandas as pd
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
import pinnacle_core as core

ap = argparse.ArgumentParser()
ap.add_argument("--pdbbind-dir", required=True)
ap.add_argument("--n", type=int, default=5)
ap.add_argument("--tol", type=float, default=0.05)
a = ap.parse_args()

log = pd.read_csv(ROOT / "results/gnn_10seed/PINNACLE_structure_processing_log.csv")
test_ids = log[(log["status"] == "ok") & (log["split"] == "test")]["pdb_id"].tolist()
ref = np.load(ROOT / "results/gnn_10seed/seed_results/gnn_seed_42.npz", allow_pickle=True)["test_full"]
assert len(ref) == len(test_ids), f"reference has {len(ref)} test predictions but the log lists {len(test_ids)} test complexes"
gnn = core.load_gnn()
rows = []
for i in range(min(a.n, len(test_ids))):
    pid = test_ids[i]
    graph, _ = core.graph_from_folder(a.pdbbind_dir, pid)
    pred = core.predict_gnn(gnn, graph)
    rows.append({"pdb_id": pid, "app_prediction": round(pred, 4), "notebook_prediction": round(float(ref[i]), 4), "abs_diff": round(abs(pred - float(ref[i])), 4),
                 "n_lig": graph["n_lig"], "n_pocket_atoms": graph["n_prot"]})
res = pd.DataFrame(rows)
print(res.to_string(index=False))
ok = bool((res["abs_diff"] < a.tol).all())
print("\nPASS - the app reproduces the notebook." if ok else "\nFAIL - differences exceed the tolerance; send this table to the developer.")
sys.exit(0 if ok else 1)
