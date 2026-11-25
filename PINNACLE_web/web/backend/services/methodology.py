"""Structured description of the pipeline. Status values: implemented / planned. Facts are those verified in the project notebooks."""

def methodology():
    return {
        "stages": [
            {"n": 1, "title": "Dataset", "status": "implemented",
             "text": "PDBbind v2020 protein-ligand complexes with experimental affinity labels (19,443 rows in the metadata CSV; 13,525 complexes after documented filtering: official split, CL1, non-covalent, valid SMILES). Structures were obtained from the PDBbind v2020 download (21 Nov 2026).",
             "facts": ["Target equals PDBbind -logKd/Ki for all 13,525 cohort complexes (0 differences)", "43 % of labels are IC50-derived; 2.7 % are bounds or approximations"]},
            {"n": 2, "title": "Ligand representation", "status": "implemented",
             "text": "Morgan fingerprints, radius 2, 2,048 bits, no chirality (RDKit).", "facts": []},
            {"n": 3, "title": "Protein representation (sequence)", "status": "implemented",
             "text": "Global amino-acid composition: the fractions of the 20 standard amino acids over the whole sequence; chains are concatenated. This is a coarse descriptor with no pocket or 3D information.", "facts": []},
            {"n": 4, "title": "Ligand-only baseline", "status": "implemented",
             "text": "Random Forest regression (250 trees, sqrt features, min_samples_leaf 2, seed 42) on the ligand fingerprint only.", "facts": []},
            {"n": 5, "title": "Protein-feature controls", "status": "implemented",
             "text": "Ligand + AAC Random Forest; the same model trained with protein features permuted across training complexes (several independent permutations); protein-only model; test-time permutation; shuffled-label sanity check; train-mean reference.", "facts": ["10 model seeds on the official split"]},
            {"n": 6, "title": "Leakage-aware validation", "status": "implemented",
             "text": "Official split audited directly (exact sequence overlap, MMseqs2 50 % identity / 80 % coverage grouping, direct chain-versus-chain identity search, ligand similarity). A supplementary protein-group-held-out split (MMseqs2 clusters, 5 random partitions) is reported. Exact-sequence grouping is never presented as identity clustering.",
             "facts": ["About 64 % of official test complexes still have a >= 50 %-identical training chain", "The group-held-out split controls proteins but not ligands"]},
            {"n": 7, "title": "Structure-aware modelling", "status": "implemented",
             "text": "Binding pocket = protein residues with at least one heavy atom within 8 Å of any ligand heavy atom. Atoms are nodes (16 features); atoms within 4.5 Å are connected by edges (distance bins + edge type). A ready-made PyTorch Geometric GINEConv network is trained with validation-based early stopping on a 2,500-complex cohort sampled by whole protein groups.",
             "facts": ["Compared with a ligand-only RF and a protein-shuffled-feature control", "10 training seeds on the identical cohort"]},
            {"n": 8, "title": "Planned / not yet done", "status": "planned",
             "text": "Larger structure cohort, calibrated uncertainty, additional architectures, mmCIF input, experimental validation. None of these are part of the current models.", "facts": []},
        ],
        "metrics": [
            {"name": "Pearson R", "text": "Linear correlation between predicted and experimental values."},
            {"name": "Spearman", "text": "Rank correlation (do predictions order complexes correctly?)."},
            {"name": "RMSE", "text": "Root-mean-square error in units of -log10(K); penalises large errors."},
            {"name": "MAE", "text": "Mean absolute error in units of -log10(K)."},
            {"name": "R²", "text": "Fraction of variance explained; can be negative if worse than predicting the training mean."},
            {"name": "Ranking power", "text": "Mean Spearman correlation within proteins (same exact sequence) that have at least 5 test ligands."},
            {"name": "Bootstrap CI", "text": "95 % intervals from resampling test complexes; we resample whole protein groups because complexes of one protein are not independent."},
        ],
        "preprocessing": {"fingerprint": "Morgan radius 2, 2048 bits", "protein_features": "20 amino-acid fractions", "pocket_cutoff_A": 8.0, "edge_cutoff_A": 4.5, "covalent_cutoff_A": 2.1,
                          "node_features": 16, "edge_features": 13},
    }
