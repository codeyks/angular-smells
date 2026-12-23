Kshitij Sharma - @codeyks

## Reference
- **Paper:** Nunes et al., *"An empirical evaluation of code smell detection in Angular applications"* ([arXiv:2604.27893](https://arxiv.org/abs/2604.27893))
- **Author's GitHub:** [github.com/maykongsn](https://github.com/maykongsn) (Maykon)

## Analysis Notebook: `angular_code_smells_analysis.ipynb`

This Jupyter Notebook reproduces the statistical analysis and visualizations from `angular_repos_updated.xlsx`.

- **Tables (printed to console):** Prevalence and distribution summaries (**Tables II–IV**), age-cohort tests with Kruskal-Wallis, Mann-Whitney U, and Cliff's delta (**Tables V–VI**), continuous age correlations (**Table VII**), and pairwise co-occurrence/Jaccard metrics (**Table VIII**).
- **Figures (saved to `./figures/`):** Generates all 7 PNG figures (`fig1_pipeline.png` through `fig7_rq3_cooccurrence_correlation.png`).
- **Requirements:** Python 3 with `numpy`, `pandas`, `matplotlib`, `seaborn`, and `scipy` installed. Place `angular_repos_updated.xlsx` in the same folder before running all cells.

# Angular Code Smells

Finds and counts code smells in Angular projects.

## Run

1. Install [Node.js](https://nodejs.org/).
2. From the project folder, install dependencies:

   ```powershell
   npm install
   ```

3. Analyze one Angular project:

   ```powershell
   npm run count-smells -- "C:\path\to\angular-project"
   ```

   Or analyze multiple Angular projects inside a folder and save a CSV report:

   ```powershell
   npm run count-smells-all -- "C:\path\to\projects" --output "results.csv"
   ```
4. LOC
## LOC Measurement: `generate_loc_count.py`

This script calculates Lines of Code (`Total_LOC`) for the repository dataset, used for size filtering (`Total_LOC >= 500`), partial correlation control, and smell density calculations (`smells / KLOC`). We have not used cloc tool because it does not gives us count of relevant files and cannot be customised for our requirements.

- **Files scanned:** `.ts`, `.tsx`, `.js`, and `.jsx` source files.
- **Exclusions:** Skips blank lines, comments (`//`, `/* ... */`), test files (`*.spec.*`, `*.test.*`), and build/dependency folders (`node_modules`, `dist`, `build`, `out`, `.angular`, `.git`, `e2e`, etc.).
- **Usage:** Set the target folder path inside `generate_loc_count.py` and run `python generate_loc_count.py` to print file-level and total LOC counts to the terminal.

## Dataset: `angular_repos_updated.xlsx`

This file contains the curated, age-balanced dataset of public, open-source Angular GitHub repositories used in our empirical study of Angular code smells.

### Overview
- **Repositories:** 297 total
- **Age balance:** 3 equal cohorts (`n = 99` each): Young (`< 2.5` years), Mid-age (`2.5 - < 7.5` years), and Mature (`>= 7.5` years)

### Key Columns
- **Repository metadata:** `GitHub repository URL`, `account_name`, `repo_name`, `created_at`, `pushed_at`, `age_in_years`, `fork`, `Excluded`, `Total_LOC`
- **Individual code smell counts (11 rules):**
  - `DOM` (Direct DOM Manipulation)
  - `IMBT` (Inefficient Method Binding in Templates)
  - `ANY` (Overuse of `any` Type)
  - `LF` (Large Function)
  - `LC` (Large Component)
  - `DC` (Duplicated Component)
  - `IIC` (Inheritance Instead of Composition)
  - `CS` (Tightly Coupled Services)
  - `PD` (Prop Drilling)
  - `TMI` (Too Many Inputs)
  - `EPC` (Excessive Prop Chains)
- **Totals:** `TOTAL` (sum of all 11 smells)
