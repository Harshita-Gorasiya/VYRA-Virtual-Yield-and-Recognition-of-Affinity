# Trained model files

| File | Needed for | How to get it |
|---|---|---|
| `gnn_full_seed42.pt` | Structure-aware GNN | included (seed-42 model from the 10-seed run) |
| `applicability.json` | size warnings for the GNN | included |
| `ligand_rf.joblib` | Ligand-only Random Forest | create with `scripts/PINNACLE_make_models.ipynb` (Colab) |
| `ligand_aac_rf.joblib` | Ligand + protein-composition Random Forest | same notebook |
| `ligand_train_fps.npz` | similarity (applicability) check for both RF models | same notebook |
| `models_meta.json` | version text shown in the app | same notebook |

A model whose files are missing is shown as **"Coming soon – model not yet available"** and cannot be selected. Nothing is ever simulated.
