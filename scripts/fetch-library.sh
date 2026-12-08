#!/usr/bin/env sh
# Downloads the offline reference library into files/library (resumable).
# Sizes as of Dec 2026. Run again any time; curl -C - resumes partial files.
set -e
cd "$(dirname "$0")/.."
K=https://download.kiwix.org/zim
get() { echo "→ $2"; curl -L -C - --retry 5 --retry-delay 5 -# -o "$1/$2" "$3"; }
get files/library nhs.uk_en_medicines.zim        $K/zimit/nhs.uk_en_medicines_2025-12.zim         # 16M  NHS drug reference
get files/library zimgit-water_en.zim             $K/other/zimgit-water_en_2024-08.zim              # 20M  water treatment library
get files/library zimgit-medicine_en.zim          $K/other/zimgit-medicine_en_2024-08.zim           # 67M  field medicine texts
get files/library zimgit-knots_en.zim             $K/other/zimgit-knots_en_2024-08.zim              # 27M
get files/library zimgit-food-preparation_en.zim  $K/other/zimgit-food-preparation_en_2025-04.zim   # 93M
get files/library zimgit-post-disaster_en.zim     $K/other/zimgit-post-disaster_en_2024-05.zim      # 615M curated survival library
get files/library appropedia_en_all_maxi.zim      $K/other/appropedia_en_all_maxi_2026-02.zim       # 555M appropriate tech: water, solar, food, sanitation
get files/library wikipedia_en_medicine_maxi.zim  $K/wikipedia/wikipedia_en_medicine_maxi_2026-10.zim # 1.7G WikiMed medical encyclopedia, with images
get files/medical  fema-are-you-ready.pdf         https://www.ready.gov/sites/default/files/2021-11/are-you-ready-guide.pdf
# --- Larger, for the Pi (uncomment there):
# Prefer the in-app download manager (/downloads) for anything else: it knows the current file names and sizes.
echo "done. $(du -sh files/library | cut -f1) in files/library"
