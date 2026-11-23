"""Create app/models/ligand_rf.joblib from the original CSV (same settings as the notebook).
Usage:  python scripts/export_ligand_rf.py --csv PDBBind_real_metadata_dataset.csv
"""
import argparse, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
import pinnacle_core as core

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", required=True, help="path to the ORIGINAL PDBBind_real_metadata_dataset.csv")
    ap.add_argument("--seed", type=int, default=42)
    a = ap.parse_args()
    meta = core.train_ligand_rf(a.csv, seed=a.seed)
    print(meta)
