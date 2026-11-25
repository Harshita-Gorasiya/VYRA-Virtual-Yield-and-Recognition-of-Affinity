# Methodology

## Stage 1: Dataset  (implemented)
PDBbind v2020 protein-ligand complexes with experimental affinity labels (19,443 rows in the metadata CSV; 13,525 complexes after documented filtering: official split, CL1, non-covalent, valid SMILES). Structures were obtained from the PDBbind v2020 download (21 Nov 2026).

* Target equals PDBbind -logKd/Ki for all 13,525 cohort complexes (0 differences)
* 43 % of labels are IC50-derived; 2.7 % are bounds or approximations

## Stage 2: Ligand representation  (implemented)
Morgan fingerprints, radius 2, 2,048 bits, no chirality (RDKit).


## Stage 3: Protein representation (sequence)  (implemented)
Global amino-acid composition: the fractions of the 20 standard amino acids over the whole sequence; chains are concatenated. This is a coarse descriptor with no pocket or 3D information.


## Stage 4: Ligand-only baseline  (implemented)
Random Forest regression (250 trees, sqrt features, min_samples_leaf 2, seed 42) on the ligand fingerprint only.


## Stage 5: Protein-feature controls  (implemented)
Ligand + AAC Random Forest; the same model trained with protein features permuted across training complexes (several independent permutations); protein-only model; test-time permutation; shuffled-label sanity check; train-mean reference.

* 10 model seeds on the official split

## Stage 6: Leakage-aware validation  (implemented)
Official split audited directly (exact sequence overlap, MMseqs2 50 % identity / 80 % coverage grouping, direct chain-versus-chain identity search, ligand similarity). A supplementary protein-group-held-out split (MMseqs2 clusters, 5 random partitions) is reported. Exact-sequence grouping is never presented as identity clustering.

* About 64 % of official test complexes still have a >= 50 %-identical training chain
* The group-held-out split controls proteins but not ligands

## Stage 7: Structure-aware modelling  (implemented)
Binding pocket = protein residues with at least one heavy atom within 8 Å of any ligand heavy atom. Atoms are nodes (16 features); atoms within 4.5 Å are connected by edges (distance bins + edge type). A ready-made PyTorch Geometric GINEConv network is trained with validation-based early stopping on a 2,500-complex cohort sampled by whole protein groups.

* Compared with a ligand-only RF and a protein-shuffled-feature control
* 10 training seeds on the identical cohort

## Stage 8: Planned / not yet done  (planned)
Larger structure cohort, calibrated uncertainty, additional architectures, mmCIF input, experimental validation. None of these are part of the current models.


## Metrics
* **Pearson R** — Linear correlation between predicted and experimental values.
* **Spearman** — Rank correlation (do predictions order complexes correctly?).
* **RMSE** — Root-mean-square error in units of -log10(K); penalises large errors.
* **MAE** — Mean absolute error in units of -log10(K).
* **R²** — Fraction of variance explained; can be negative if worse than predicting the training mean.
* **Ranking power** — Mean Spearman correlation within proteins (same exact sequence) that have at least 5 test ligands.
* **Bootstrap CI** — 95 % intervals from resampling test complexes; we resample whole protein groups because complexes of one protein are not independent.
