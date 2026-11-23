# PINNACLE Data Card

**Project:** Binding-Affinity Regression Using PDBBind (Project 20) — PINNACLE
**Team:** Harshita Gorasiya, Janisha Sonigara, Manushree Padature · ATLAS SkillTech University, Mumbai
**Status:** v2 — written from the supplied CSV, the executed notebooks and the PDBbind v2020 download. Items marked **[TO CONFIRM]** are not recorded in any supplied file.

## 1. Summary
A table of protein–ligand complexes with ligand SMILES, protein sequences, an experimental affinity value (negative log of a binding constant) and a predefined train/validation/test assignment. The CSV has **no 3D coordinates**; structures come from the separately downloaded PDBbind v2020 files.

| Item | Value |
|---|---|
| Metadata file | `PDBBind_real_metadata_dataset.csv` (never modified) |
| SHA-256 | `7bb4e54e66c0c58ab74263edb8c2a2d677c2474cfc4ae4dec1eb31a231b10f8a` (identical in every executed run) |
| Raw size | 19,443 rows × 16 columns |
| Metadata-study cohort | 13,525 complexes (train 7,384 / validation 1,891 / test 4,250) |
| Structure files | PDBbind v2020, found for **all 13,525** cohort complexes |
| 3D cohort (GNN) | 2,500 complexes (train 1,294 / validation 474 / test 732), whole protein groups sampled with seed 42; graphs built for all 2,500, 0 failures |

## 2. Provenance, version and access
| Item | Status |
|---|---|
| Structure source | PDBbind v2020 from pdbbind-plus.org.cn/download, **downloaded 21 Nov 2026** by a registered user. Files: `PDBbind_v2020_refined.tar.gz` (690.9 MB), `PDBbind_v2020_other_PL.tar.gz` (1,882.9 MB), `PDBbind_v2020_plain_text_index.tar.gz` (3.2 MB). The refined set has 5,316 and the general-minus-refined set 14,127 complexes (total 19,443 = CSV rows). |
| Metadata CSV | Project documents describe it as LP-PDBBind-derived metadata (columns `new_split`, `CL1`–`CL3`, `covalent`) over PDBbind v2020. **[TO CONFIRM exact source URL / commit]** |
| Licence / terms | PDBbind access requires registration and academic-use terms; the licence text must be read and quoted here. **[TO CONFIRM]** PDBbind structure files are **not** redistributed in this repository. |
| Brief vs cohort | The brief names the refined set; the cohort is 69 % general-set, 29 % refined-set, 2 % core-set. A refined-only sensitivity run is included. |

## 3. Columns
| Column | Meaning |
|---|---|
| `Unnamed: 0` | **PDB ID** — unique for all 19,443 rows (the only valid identifier) |
| `header` | Protein-class label (780 distinct values) — **not** an identifier |
| `smiles`, `seq` | Ligand SMILES (322 missing); protein sequence, chains joined by `:` |
| `category`, `resolution`, `date`, `type` | Source subset, crystal resolution (Å), complex date, coarse protein class |
| `new_split` | Predefined train/val/test assignment (648 missing) |
| `CL1`,`CL2`,`CL3`,`remove_for_balancing_val` | Cleaning flags; only CL1 is used. Meaning of the others **[TO CONFIRM]** |
| `kd/ki`, `value`, `covalent` | Measurement string; numeric target; covalent-binder flag |

## 4. Cohort construction (every filter counted)
| Step | Rows remaining | Removed |
|---|---|---|
| Raw rows | 19,443 | — |
| Official split is train/val/test | 18,795 | 648 |
| Non-empty SMILES | 18,473 | 322 |
| CL1 = True | 13,807 | 4,666 |
| covalent = False | 13,534 | 273 |
| RDKit can parse SMILES | 13,525 | 9 (all training) |

## 5. Composition of the 13,525-complex cohort
| Split | General | Refined | Core | Total |
|---|---|---|---|---|
| Train | 5,107 | 2,160 | 117 | 7,384 |
| Validation | 1,334 | 521 | 36 | 1,891 |
| Test | 2,902 | 1,240 | 108 | 4,250 |

**Target (`value`).** Mean 6.42, SD 1.89, range 0.40–15.22 (split means: train 6.21, validation 6.89, test 6.57).

**What the target actually is.** `value` equals PDBbind's own **−logKd/Ki** for all 13,525 cohort complexes (label cross-check: **0 differences**, measurement strings identical), but that field **mixes measurement types**:

| Measurement | Rows | Share |
|---|---|---|
| IC50-derived | 5,876 | 43.4 % |
| Kd | 4,046 | 29.9 % |
| Ki | 3,603 | 26.6 % |

367 rows (2.7 %) carry a relation other than `=` (`>` 160, `<` 111, `~` 93, `<=` 2, `>=` 1): bounds or approximations. IC50 values depend on assay conditions and are not dissociation constants. The maximum 15.22 corresponds to Kd = 0.6 fM for a biotin-binding protein (matches its source string).

Other properties: median resolution 2.00 Å (74 missing); dates 1982–2019; 8,760 distinct sequences; 19.7 % multi-chain; 284 rows in 129 duplicate (SMILES + sequence) groups.

## 6. Structure processing (3D cohort)
* All 13,525 cohort complexes had structure files in the downloaded PDBbind folders.
* **Pocket:** protein residues with at least one heavy atom within **8 Å** of any ligand heavy atom (all heavy atoms of those residues kept; hydrogens and waters dropped, first alternate location kept).
* **Graph:** nodes = ligand + pocket heavy atoms (16 features: element, is-ligand, backbone, ligand aromatic/ring/charge); edges within 4.5 Å with 8 distance bins + 5 edge types (protein covalent = distance ≤ 2.1 Å, an approximation).
* **Quality checks:** 2,500/2,500 graphs built; ligands read from SDF (2,139) or MOL2 fallback (361); every ligand's heavy-atom count matched its CSV SMILES. Median graph: 29 ligand atoms, 49 pocket residues, 385 pocket atoms.

## 7. Splits and leakage controls
**Official split** (used for the main experiments). Overlap with training:

| | Exact sequence | Same MMseqs group | Exact SMILES |
|---|---|---|---|
| Validation | 2.06 % | 57.54 % | 0 % |
| Test | 14.09 % | 63.98 % | 0 % |

A direct chain-versus-chain MMseqs2 search (≥ 30 % identity, ≥ 80 % coverage) agrees: 63.7 % of test complexes (longest chain) have a training chain with ≥ 50 % identity, 56.9 % with ≥ 90 %. Ligand similarity is controlled (median max-Tanimoto 0.35; 0.4 % of test ligands ≥ 0.9). So the official split controls **ligands** but not **proteins**.

**Protein-group-held-out split:** pooled cohort re-split by MMseqs2 protein group (50 % identity, 80 % coverage); no group appears in two partitions (asserted). Not comparable with the official split; does not control ligand similarity (13 % of test ligands ≥ 0.9 similar to training). Five random partitions are reported.

## 8. Known limitations and biases
1. Mixed target (Kd/Ki/IC50, bounds) from many laboratories.
2. Crystal-structure and publication bias; transferases and hydrolases ≈ 62 % of complexes.
3. Ligand and protein redundancy between training and test.
4. Distribution shift between splits (validation mean is 0.68 above training).
5. Global amino-acid composition cannot represent a binding pocket.
6. The 3D cohort is a reduced sample (2,500 of 13,525) selected by protein group.
7. PDBbind-prepared structures contain modelling choices (protonation, missing atoms).
8. A benchmark correlation does not demonstrate real-world drug-design utility.

## 9. Reproducibility
Seeds, library versions, parameters and the dataset hash are stored in `results/*/PINNACLE_*run_configuration.json`. Random Forest settings (250 trees, `max_features`=sqrt, `min_samples_leaf`=2) were fixed in advance. GNN training is **not exactly reproducible** across runs/hardware: an earlier 3-seed run gave different GNN numbers than the final run, which is why the final estimate uses 10 seeds. Metadata-study results reproduced to floating-point precision in three separate runs.

## 10. Intended and non-intended use
**Intended:** an academic comparison of ligand-only and protein-aware models with controls under a documented split.
**Not intended:** ranking real drug candidates, clinical or commercial decisions, or any claim that a model learned binding physics.
