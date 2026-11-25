# Model card — PINNACLE models

**Status:** research prototype (ATLAS SkillTech University). Not validated for real drug-discovery decisions.

## Target
`-log10(K)` as in PDBbind's `-logKd/Ki` field. K may be Kd, Ki or IC50-derived (about 43 % of training labels are IC50-derived), so it is **not** a pure pKd. The CSV target equals PDBbind's own value for all 13,525 cohort complexes (0 differences).

## Models
| ID | Name | Inputs | Training data |
|---|---|---|---|
| `ligand_rf` | Ligand-only Random Forest | ligand SMILES (Morgan r=2, 2,048 bits) | official training split, 7,384 complexes |
| `ligand_aac_rf` | Ligand + protein-composition RF | SMILES + protein sequence (20 amino-acid fractions) | same 7,384 complexes |
| `structure_gnn` | Structure-aware GNN (PyG GINEConv x3, hidden 128) | protein PDB + ligand pose → 8 Å pocket atom graph | 2,500-complex PDBbind v2020 cohort (whole protein groups), seed 42 model |

Random Forest settings: 250 trees, `max_features`=sqrt, `min_samples_leaf`=2, seed 42 (fixed in advance).

## Measured performance (from the result files in `artifacts/metrics/`)
**Official test split (4,250 complexes), mean ± SD over 10 seeds**

| Model | Pearson R | RMSE | MAE |
|---|---|---|---|
| Ligand-only RF | 0.502 ± 0.002 | 1.557 ± 0.003 | 1.263 |
| Ligand + AAC RF | 0.516 ± 0.006 | 1.560 ± 0.004 | 1.268 |

**3D cohort test set (732 complexes), mean ± SD over 10 seeds**

| Model | Pearson R | RMSE | MAE |
|---|---|---|---|
| Ligand-only RF | 0.466 ± 0.004 | 1.528 ± 0.004 | 1.259 |
| Full GNN | 0.459 ± 0.022 | 1.459 ± 0.027 | 1.176 |
| Protein-shuffled GNN | 0.395 ± 0.057 | 1.515 ± 0.039 | 1.219 |

Paired seed-level comparisons are in `artifacts/metrics/PINNACLE_gnn10_paired_seed_differences.csv` and on the website's Performance page.

## Intended use
Academic comparison of ligand-only and protein-aware models; teaching and demonstration.

## Out-of-scope use
Ranking real drug candidates, clinical or commercial decisions, claims that a model learned binding physics.

## Known limitations
* Mixed Kd/Ki/IC50 labels from many laboratories; 2.7 % are bounds or approximations.
* About 64 % of official test complexes have a ≥ 50 %-identical protein chain in training (direct MMseqs2 search); ligand similarity is controlled.
* Reliability drops for ligands dissimilar to the training data (the app reports max Tanimoto similarity).
* The GNN was trained on a reduced cohort; its training is not exactly reproducible across runs/hardware, which is why 10 seeds are reported.
* No calibrated uncertainty; the Random-Forest tree spread is only a rough indicator.
* No experimental validation.
