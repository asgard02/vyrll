"""Evidence for keeping a stable multi-person conversation in the full frame.

Samples are consecutive analysis images, normally about 1.2 seconds apart.
Three distinct faces must persist for three samples; each center may move by at
most 0.08 of the source width and 0.08 of the source height per sample.
"""
from itertools import combinations, permutations
import math

MIN_FACES = 3
MIN_SAMPLES = 3
POSITION_TOLERANCE = 0.08


def distinct_full_frame_faces(raw, min_area_ratio=0.15, min_absolute_area=0.0015,
                              min_distance=0.10):
    """Deduplicate in two dimensions so people stacked in video-call tiles survive."""
    if not raw:
        return []
    largest = max(face[2] for face in raw)
    candidates = [face for face in raw
                  if face[2] >= min_absolute_area and face[2] >= min_area_ratio * largest]
    candidates.sort(key=lambda face: (face[3], face[2]), reverse=True)
    kept = []
    for face in candidates:
        if all(abs(face[0] - old[0]) >= min_distance or
               abs(face[1] - old[1]) >= min_distance for old in kept):
            kept.append(face)
    return kept


def summarize_stable_faces(samples):
    counts = []
    tracks = []
    longest = 0
    for sample in samples:
        faces = []
        for face in sample or []:
            try:
                x, y = float(face[0]), float(face[1])
            except (TypeError, ValueError, IndexError):
                continue
            if math.isfinite(x) and math.isfinite(y) and 0 <= x <= 1 and 0 <= y <= 1:
                faces.append((x, y))
        counts.append(len(faces))
        next_tracks = []
        # The detector orders candidates by confidence/area; cap combinatorics.
        for triple in combinations(faces[:8], MIN_FACES):
            run = 1
            for old, old_run in tracks:
                if any(all(abs(a[0] - b[0]) <= POSITION_TOLERANCE and
                               abs(a[1] - b[1]) <= POSITION_TOLERANCE
                               for a, b in zip(old, ordered))
                       for ordered in permutations(triple)):
                    run = max(run, old_run + 1)
            next_tracks.append((triple, run))
            longest = max(longest, run)
        tracks = next_tracks
    stable = longest >= MIN_SAMPLES
    if stable:
        reason = "stable_three_faces"
    elif len(counts) < MIN_SAMPLES:
        reason = "insufficient_samples"
    elif max(counts, default=0) < MIN_FACES:
        reason = "fewer_than_three_faces"
    else:
        reason = "positions_unstable"
    return {"stable": stable, "reason": reason, "sample_count": len(counts),
            "face_counts": counts, "longest_stable_run": longest,
            "min_samples": MIN_SAMPLES, "position_tolerance": POSITION_TOLERANCE}
