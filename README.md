# PINNACLE — Binding-Affinity Regression Using PDBBind

**Project 20 · ATLAS SkillTech University, Mumbai · B.Tech CS (AI & ML)**
**Team:** Harshita Gorasiya, Janisha Sonigara, Manushree Padature

## 🌐 Live website — VYRA

**https://vyra-v509.onrender.com**

**VYRA** (Virtual Yield and Recognition of Affinity) is the public website of this project. It lets anyone try the trained models in the browser:

* **Predict** binding affinity (−log10 K) from a ligand SMILES (ligand-only RF), SMILES + protein sequence (ligand + AAC RF), or a protein `.pdb` + ligand pose (structure-aware GNN).
* **Performance**: every table and plot is read from the real result files; nothing is simulated.
* **Methodology, data card and limitations** pages.

Source: [`PINNACLE_web/web/`](PINNACLE_web/web/) (Flask backend + plain HTML/CSS/JS front end). It is deployed on Render's free plan from `render.yaml`, and every push to `main` redeploys it. After 15 minutes without visitors the site sleeps, so the first visit can take about a minute to load.

> Research prototype. Predictions are not experimental evidence and must not be used for real drug-discovery decisions.

## Question
Does protein information improve protein–ligand binding-affinity prediction, or can a ligand-only model do as well?
A high correlation alone does not show that a model learned binding; it may have learned ligand chemistry, protein identity, or train/test similarity. This project therefore compares models **with controls** under a documented split.

## What is in this repository
```
PINNACLE/
├── README.md
├── requirements.txt            packages for the notebooks
├── requirements-app.txt        packages for the web app
├── notebooks/
│   ├── PINNACLE_FINAL_with_3D.ipynb   main notebook (25 stages: metadata study + 3D study)
│   └── PINNACLE_GNN_10seed.ipynb      10-seed GNN robustness run (final GNN estimate)
├── render.yaml                 Render deployment config for the VYRA website
├── PINNACLE_web/web/           VYRA website (Flask + HTML/JS), deployed at vyra-v509.onrender.com
├── app/
│   ├── app.py                  Streamlit web app
│   ├── pinnacle_core.py        graph construction + models (code copied from the notebook)
│   └── models/                 gnn_full_seed42.pt, applicability.json  (+ ligand_rf.joblib, created locally)
├── scripts/
│   ├── export_ligand_rf.py     creates the ligand-only model file from the CSV
│   └── selftest.py             checks that the app reproduces the notebook's predictions
├── results/
│   ├── metadata_study/         sections 1-17 outputs (ligand / sequence-only study)
│   ├── structure_study/        sections 18-25 outputs (3D study, 3-seed run)
│   └── gnn_10seed/             10-seed GNN run (+ per-seed predictions)
└── docs/DATA_CARD.md
```
Add your **executed** notebooks (downloaded from Colab with outputs) next to the unexecuted copies in `notebooks/`.

## Streamlit app (local demo)
```bash
pip install -r requirements-app.txt
python scripts/export_ligand_rf.py --csv PDBBind_real_metadata_dataset.csv     # once (1-2 min); or use the sidebar button in the app
streamlit run app/app.py
```
* **Tab 1 – Ligand-only:** enter a SMILES → prediction from the trained Random Forest, with a similarity-to-training indicator.
* **Tab 2 – Structure-aware GNN:** upload a protein `.pdb` and ligand pose (`.sdf`/`.mol2`), or point to a local PDBbind folder + PDB ID → the app extracts the 8 Å pocket, builds the graph, and predicts with the trained GNN (also shows the ligand-only prediction for comparison). A SMILES alone is **not** enough for the GNN.
* **Tab 3 – Evidence:** the final tables and plots. **Tab 4 – Limitations.**
* **Check before the exhibition:** `python scripts/selftest.py --pdbbind-dir <your PDBbind folder> --n 5` must print PASS (it confirms the app reproduces the notebook's GNN predictions).
* The app uses only the real trained models; nothing is hard-coded.

## Scope — read this first
* **Sections 1–17** use ligand SMILES and protein **amino-acid composition** only. They are a metadata/sequence study, **not** structure-aware.
* **Sections 18–25** use real **PDBbind v2020** structures: 8 Å binding pockets, atom graphs, and a ready-made PyTorch Geometric GNN (`GINEConv`).
* Models are compared only on identical splits and cohorts. The 3D comparison uses a **reduced cohort** (whole protein groups, cap set in the configuration).

## Models (central comparison)
| Model | Input |
|---|---|
| A. Full GNN | Protein pocket + ligand atom graph |
| B. Ligand-only Random Forest | Morgan fingerprints (radius 2, 2,048 bits) |
| C. Protein-shuffled GNN | Same graphs, protein atom features taken from a different complex; retrained |

Extra controls: train-mean predictor, protein-only RF, ligand + AAC RF, training-permuted AAC RF, test-time permuted inputs, shuffled-label sanity check.
Metrics: Pearson R, Spearman, RMSE, MAE, R², per-protein ranking power, 95 % **protein-group** bootstrap CIs, paired bootstrap differences.

## Data (not included)
* Labels/metadata: `PDBBind_real_metadata_dataset.csv` (LP-PDBBind-derived metadata over PDBbind v2020; see the Data Card for the open provenance items).
* Structures: **PDBbind v2020**, downloaded 21 Nov 2026 from pdbbind-plus.org.cn (free for registered users): `PDBbind_v2020_refined.tar.gz`, `PDBbind_v2020_other_PL.tar.gz`, `PDBbind_v2020_plain_text_index.tar.gz`.
* **Do not commit or redistribute PDBbind files.** Register yourself and follow the PDBbind licence.

## How to reproduce
1. Open `PINNACLE_Complete.ipynb` in Google Colab. For the GNN stage choose a **GPU** runtime.
2. Put the three PDBbind `.tar.gz` files in Google Drive at `MyDrive/PDBbind_v2020/` (path configurable).
3. Run all cells. Upload the original CSV when asked and allow Drive access.
4. Every stage reports OK / FAILED / SKIPPED. Outputs are bundled in `pinnacle_outputs.zip`.
5. Quick smoke test: set `FAST_MODE = True` (tiny models; never report these numbers).
6. Set `SKIP_HEAVY_EXPERIMENTS = True` to skip the long Random-Forest stages and run only the data/audit and 3D stages.

## Results

### Metadata study (official split, test set; mean ± SD over 10 model seeds)
| Model | Pearson R | RMSE |
|---|---|---|
| Ligand-only RF | 0.502 ± 0.002 | 1.557 |
| Ligand + AAC RF | 0.516 ± 0.006 | 1.560 |
| Training-permuted AAC RF | 0.500 ± 0.006 | 1.562 |
| Protein-only RF (AAC) | 0.159 | 1.899 |
| Shuffled-label sanity check | 0.025 | 1.781 |

Summary: AAC gives a small, seed-consistent gain in correlation but no reduction in error; the gain is not significant under protein-group bootstrap and is not consistent across protein-group-held-out partitions. See `results/metadata_study/`.

### Structure study (3D cohort: PDBbind v2020 structures, 2,500 complexes; train 1,294 / validation 474 / test 732)
All 13,525 cohort complexes had structure files; graphs were built for all 2,500 selected complexes (0 failures; every ligand's heavy-atom count matched its CSV SMILES). The CSV target equals PDBbind's own `-logKd/Ki` for all 13,525 complexes (0 differences). Results below are from the final single run in which all 25 stages succeeded.

**Primary seed (42, fixed in advance), test set, 95 % protein-group bootstrap CI**
| Model | Pearson R [CI] | RMSE [CI] | Spearman | MAE | Ranking power (21 proteins) |
|---|---|---|---|---|---|
| Full GNN | 0.436 [0.338, 0.572] | 1.480 [1.376, 1.587] | 0.326 | 1.205 | 0.305 |
| Ligand-only RF | 0.466 [0.363, 0.599] | 1.525 [1.397, 1.653] | 0.415 | 1.258 | 0.253 |
| Protein-shuffled GNN | 0.437 [0.338, 0.567] | 1.473 [1.346, 1.598] | 0.389 | 1.191 | 0.259 |
| Train-mean reference | — | 1.628 [1.499, 1.760] | — | 1.316 | — |

**Final estimate — 10 training seeds on the identical cohort** (separate notebook `PINNACLE_GNN_10seed.ipynb`, run after the 3-seed run showed large run-to-run variability). Test set, mean ± SD over seeds:
| Model | Pearson R | RMSE | MAE | Spearman | Ranking power |
|---|---|---|---|---|---|
| Train-mean reference | — | 1.628 | 1.316 | — | — |
| Ligand-only RF | 0.466 ± 0.004 | 1.528 ± 0.005 | 1.259 ± 0.005 | 0.411 | 0.223 |
| Full GNN | 0.459 ± 0.022 | 1.459 ± 0.027 | 1.176 ± 0.020 | 0.381 | 0.272 |
| Protein-shuffled GNN | 0.395 ± 0.057 | 1.515 ± 0.039 | 1.219 ± 0.031 | 0.341 | 0.312 |
| Full GNN, protein features shuffled at test time | 0.431 ± 0.015 | 1.494 ± 0.025 | 1.215 ± 0.035 | 0.357 | 0.256 |

**Paired differences across the 10 seeds** (t-interval over seeds; reflects training randomness only, same test set):
* Full GNN − ligand-only RF: R −0.008 [−0.023, +0.008] (not distinguishable); RMSE −0.069 [−0.088, −0.050] and MAE −0.083 [−0.097, −0.069], lower in 10/10 seeds.
* Full GNN − protein-shuffled GNN: R +0.064 [+0.013, +0.114] (10/10 seeds); RMSE −0.056 [−0.095, −0.017] (9/10); MAE −0.043 [−0.075, −0.012] (8/10).
* Full GNN − full GNN with test-time shuffle: R +0.027 [+0.007, +0.048] (8/10 seeds).

**Uncertainty from the test set itself** (protein-group bootstrap, 47 test protein groups, using the 10-seed average prediction of each GNN and the seed-42 RF): Full GNN − RF: R +0.020 [−0.074, +0.113]; RMSE −0.106 [−0.195, −0.018]; MAE −0.110 [−0.187, −0.026]. Full GNN − shuffled GNN: R +0.042 [−0.001, +0.078]; RMSE −0.042 [−0.065, −0.008]; MAE −0.039 [−0.064, −0.002]. (Averaging 10 networks is more favourable to the GNN than a single network, so the per-seed table above is the fairer headline.)

**Reading the results (cautiously):**
* **Full GNN vs ligand-only RF:** about equal correlation, but the GNN has consistently **lower error** (all 10 seeds; also under protein-group bootstrap). Its advantage is in the dense middle of the affinity range; it is worse than the RF for weak binders (affinity 4–6).
* **Full GNN vs protein-shuffled GNN (retrained):** the correctly paired model is better in R, RMSE and MAE in most seeds; the effect is modest. Part of the gap is that training on random protein features is harmful noise, not only that correct protein chemistry is informative; the shuffle keeps pocket size and geometry.
* Shuffling protein features only **at test time** hurts the trained full GNN slightly, so the model reads protein features but relies on them only moderately.
* **An earlier 3-seed run gave different GNN numbers** for the same code (GPU/CPU training is not exactly reproducible, and 3 seeds were too few). The 10-seed estimate supersedes it. The 10-seed run recorded the CPU build of PyTorch (`2.14.1+cpu`), so it was most likely trained on CPU.
* This is one reduced cohort (2,500 complexes, 732 test complexes from 47 protein groups); conclusions are specific to it.

## Known limitations
* The target mixes Kd, Ki and IC50-derived values (43 % IC50 in the cohort) and includes ~2.7 % bound/approximate values.
* The official split controls ligand similarity but, measured directly, ~64 % of test complexes have a training chain with ≥ 50 % identity (see Data Card).
* The protein-group-held-out split controls proteins but not ligands.
* The 3D cohort is reduced; GNN training is not exactly reproducible across runs/hardware (see above); the final estimate uses 10 seeds; the GNN is a small ready-made architecture.
* The protein-shuffled control removes protein atom *chemistry*, not pocket size or geometry.
* Protein covalent/non-covalent edge labels are distance-based approximations.
* A benchmark correlation does not demonstrate real-world drug-design utility.

## Licence / citation
Add your chosen code licence here. Cite PDBbind and LP-PDBBind per their terms (verify the references before submission).
