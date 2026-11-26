# VYRA web platform

**VYRA** (Virtual Yield and Recognition of Affinity) is the website of the PINNACLE project (Protein Interaction Network for Novel Affinity Computation and Ligand Evaluation).

**Live:** https://vyra-v509.onrender.com

A research website for the PINNACLE project (protein–ligand binding-affinity prediction, ATLAS SkillTech University).
Flask backend (REST API + serves the site) and a dependency-free front end (HTML/CSS/JavaScript, no build step).

**Honesty rules built into the code:** only models whose trained files exist can be used (others show *"Coming soon – model not yet available"*); every number on the Performance page is read from the real result files in `artifacts/metrics/`; nothing is simulated.

## Models
| ID | Model | Inputs | Files needed |
|---|---|---|---|
| `ligand_rf` | Ligand-only Random Forest | SMILES | `ligand_rf.joblib`, `ligand_train_fps.npz` |
| `ligand_aac_rf` | Ligand + protein-composition RF | SMILES + protein sequence | `ligand_aac_rf.joblib`, `ligand_train_fps.npz` |
| `structure_gnn` | Structure-aware GNN | protein `.pdb` + ligand `.sdf/.mol2` pose | `gnn_full_seed42.pt` (included) |

## Run locally (Windows)
1. Install Python 3.11 or 3.12 (tick "Add to PATH").
2. In this folder open Command Prompt and run:
```
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```
3. Create the Random Forest files once: open `scripts/PINNACLE_make_models.ipynb` in Google Colab, run it, upload the original CSV, and put the 4 downloaded files into `artifacts/trained_models/`.
4. Start: `python run_local.py` and open http://localhost:8000
5. (Optional) run the tests: `python -m unittest tests.test_backend -v` and `node tests/test_views.js`

## Deploy (Render, Docker)
The site is deployed on Render from `render.yaml` at the repository root (free plan, Docker, root directory `PINNACLE_web/web`, health check `/api/health`). Every push to `main` redeploys it automatically.
* First deploy: https://render.com/deploy?repo=https://github.com/Harshita-Gorasiya/VYRA-Virtual-Yield-and-Recognition-of-Affinity, then sign in with GitHub and click **Apply**.
* The free plan has 512 MB of memory. The Random Forest models fit easily; the structure GNN (PyTorch) brings peak use close to the limit.
* The `Dockerfile` reads the `PORT` variable that Render sets. A Hugging Face Docker Space also works: use `HF_SPACE_README.md` as that Space's `README.md`.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | status, loaded models, versions |
| GET | `/api/models` | models, availability, required inputs, target definition |
| POST | `/api/validate/ligand` | SMILES validation, descriptors, structure image |
| POST | `/api/validate/protein` | sequence (JSON) or FASTA / PDB file validation |
| POST | `/api/validate/ligand-structure` | ligand pose file validation |
| POST | `/api/predict` | run an available model (form-data or JSON) |
| GET | `/api/prediction/<id>` | retrieve a prediction from memory (lost on restart) |
| GET | `/api/metrics` | evaluation tables read from `artifacts/metrics/` |
| GET | `/api/methodology` | pipeline description |

## Security and limits
Input size limits (SMILES 600 chars, sequence 10,000 residues, files 30/10 MB, request 45 MB), file-type checks, temporary files deleted after use, no user-uploaded file is ever loaded as a model, no filesystem paths in errors, optional CORS via `PINNACLE_CORS_ORIGINS`.

## Folder structure
```
backend/            Flask app + services (core, preprocessing, prediction, metrics, methodology)
frontend/           index.html, css/, js/ (charts, views, app)
artifacts/          trained_models/, metrics/ (real CSVs), plots/ (real PNGs)
docs/               DATA_CARD.md, model_card.md, methodology.md
tests/              test_backend.py, test_views.js
scripts/            PINNACLE_make_models.ipynb
```

## Not for
Real drug-discovery decisions. Predictions are not experimental evidence (typical test RMSE ≈ 1.5 units of −log10(K)). PDBbind files are not distributed here.
