"""Reads the REAL evaluation files produced by the notebooks. Nothing here is typed in by hand."""
import math
from pathlib import Path
import pandas as pd

FILES = {
    "metadata_official_seeds": "PINNACLE_official_test_seed_summary.csv",
    "metadata_official_central": "PINNACLE_official_central_table.csv",
    "metadata_official_paired": "PINNACLE_official_paired_bootstrap.csv",
    "metadata_group_partitions": "PINNACLE_group_repeated_partitions_summary.csv",
    "metadata_group_central": "PINNACLE_group_central_table.csv",
    "metadata_affinity_bins": "PINNACLE_official_error_by_affinity_bin.csv",
    "metadata_similarity_bins": "PINNACLE_official_performance_by_ligand_similarity.csv",
    "metadata_sensitivity": "PINNACLE_sensitivity_test_summary.csv",
    "leakage_direct_identity": "PINNACLE_official_direct_chain_identity.csv",
    "leakage_overlap": "PINNACLE_official_overlap_audit.csv",
    "structure_10seed": "PINNACLE_gnn10_FINAL_seed_summary.csv",
    "structure_10seed_paired": "PINNACLE_gnn10_paired_seed_differences.csv",
    "structure_central_3seed": "PINNACLE_FINAL_three_model_central_table.csv",
    "structure_affinity_bins": "PINNACLE_gnn_error_by_affinity_bin.csv",
    "label_crosscheck": "PINNACLE_label_crosscheck_summary.csv",
    "structure_processing_summary": "PINNACLE_structure_processing_summary.csv",
}
HISTORY_FILE = "PINNACLE_gnn10_training_history.csv"
PLOTS = [("official_prediction_residual_plots.png", "Metadata models, official split: predicted vs experimental and residuals"),
         ("group_prediction_residual_plots.png", "Metadata models, protein-group-held-out split: predicted vs experimental and residuals"),
         ("gnn_prediction_residual_plots.png", "3D cohort (3-seed run, seed 42): predicted vs experimental and residuals"),
         ("gnn10_seed_spread.png", "3D cohort: spread of test R and RMSE over 10 seeds"),
         ("gnn_validation_curves.png", "3D cohort (3-seed run): validation curves with early stopping"),
         ("official_seed_spread_boxplot.png", "Metadata models, official split: spread over 10 seeds")]


def _clean(v):
    if isinstance(v, float):
        return None if (math.isnan(v) or math.isinf(v)) else round(v, 4)
    return v


def _records(df):
    return [{k: _clean(v.item() if hasattr(v, "item") else v) for k, v in row.items()} for row in df.to_dict("records")]


def load_all(metrics_dir, plots_dir):
    metrics_dir, plots_dir = Path(metrics_dir), Path(plots_dir)
    sections, missing = {}, []
    for key, fn in FILES.items():
        p = metrics_dir / fn
        if p.exists():
            try:
                sections[key] = _records(pd.read_csv(p))
            except Exception:
                missing.append(fn)
        else:
            missing.append(fn)
    p = metrics_dir / HISTORY_FILE
    if p.exists():
        h = pd.read_csv(p)
        g = h.groupby(["Model", "Epoch"]).agg(Val_RMSE_mean=("Val_RMSE", "mean"), n_seeds=("Seed", "nunique")).reset_index()
        sections["structure_training_curves"] = _records(g[g["n_seeds"] >= 3])
    else:
        missing.append(HISTORY_FILE)
    plots = [{"file": f, "caption": c, "url": f"/artifacts/plots/{f}"} for f, c in PLOTS if (plots_dir / f).exists()]
    return {"sections": sections, "plots": plots, "missing_files": missing}


def reference_performance(sections):
    """Typical test performance of each deployable model, taken from the real result tables."""
    out = {}

    def find(rows, name):
        return next((r for r in (rows or []) if r.get("Model") == name), None)
    for mid, key, name, note in [
            ("ligand_rf", "metadata_official_seeds", "Ligand-only RF", "official test split (4,250 complexes), mean over 10 seeds"),
            ("ligand_aac_rf", "metadata_official_seeds", "Ligand + AAC RF", "official test split (4,250 complexes), mean over 10 seeds"),
            ("structure_gnn", "structure_10seed", "Full GNN", "3D-cohort test set (732 complexes), mean over 10 seeds")]:
        r = find(sections.get(key), name)
        if r:
            out[mid] = {"pearson_r": r.get("Pearson_R_mean"), "rmse": r.get("RMSE_mean"), "mae": r.get("MAE_mean"), "n_seeds": r.get("n_seeds"), "evaluated_on": note}
    return out
