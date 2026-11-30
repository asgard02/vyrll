/**
 * Ajuste une plage de segments pour qu'elle tienne dans une durée cible.
 * Chaque tour de raccourcissement doit changer les index : sinon une plage
 * sans fin de phrase rejoue le même couple et bloque le thread.
 */

export function isCleanSentenceEnd(text) {
  if (!text) return false;
  const trimmed = String(text).trim();
  if (/[.!?]\s*$/.test(trimmed)) return true;
  const naturalEnds = /\b(donc|voilà|voila|exactement|absolument|merci|ok|okay|parfait|exactly|right|alright|anyway)\s*$/i;
  return naturalEnds.test(trimmed);
}

export function isCleanBoundary(segments, index, pauseBoundaryIndexes) {
  if (!segments?.length) return false;
  const safeIdx = Math.max(0, Math.min(segments.length - 1, index));
  const text = segments[safeIdx]?.text || "";
  if (isCleanSentenceEnd(text)) return true;
  return pauseBoundaryIndexes?.has(safeIdx) === true;
}

export function isCleanStartBoundary(segments, index, pauseBoundaryIndexes) {
  if (!segments?.length) return false;
  if (index <= 0) return true;
  return isCleanBoundary(segments, index - 1, pauseBoundaryIndexes);
}

function stripLeadingQuote(text) {
  return String(text || "").trim().replace(/^["'««“”]+/, "");
}

/** Le segment suivant enchaîne le même sujet (coupe = idée en suspens). */
function looksLikeStrongContinuation(text) {
  const t = stripLeadingQuote(text);
  if (!t) return false;
  return /^(parce que|parce qu['’]|car |c['’]est[- ]à[- ]dire|c['’]est a dire|ce qui |ce que |c['’]est pour ça|c['’]est pour ca|c['’]est pour cela|du coup |donc |ça veut dire|ca veut dire|ça signifie|en fait |en plus |par exemple|for example|for instance|notamment |autrement dit|sauf que |c['’]est que |because |which |that['’]?s why|that is why|that means |meaning |in other words|specifically |in fact |plus |i mean |which means |as in |so that |so the )/i.test(
    t
  );
}

/** Phrase finie mais qui ouvre encore le sujet (setup, deux-points, "le truc c'est que."). */
function looksLikeHangingSetup(text) {
  const t = String(text || "").trim();
  if (!t) return false;
  if (/[:…]\s*$/.test(t)) return true;
  if (/\b(et|and|mais|but|parce que|because|donc|so)\s*$/i.test(t)) return true;
  return /(le truc c['’]est que|the thing is|c['’]est que|here['’]?s why|voici pourquoi|la raison c['’]est|the reason is|par exemple|for example|notamment|specifically|ce qui est dingue|what['’]?s crazy is|here['’]?s the thing|le problème c['’]est|the problem is|wait for it)\s*[.!?…]?\s*$/i.test(
    t
  );
}

/**
 * true si couper après `index` ferme le sujet précis, pas seulement une phrase.
 * Une phrase avec un point peut encore être au milieu du raisonnement.
 */
export function isIdeaClosedAt(segments, index) {
  if (!segments?.[index]) return false;
  if (looksLikeHangingSetup(segments[index].text)) return false;
  const next = segments[index + 1];
  if (!next) return true;
  if (looksLikeStrongContinuation(next.text)) return false;
  return true;
}

/**
 * Étend ou réduit la plage [iStart, iEnd] pour que la durée soit dans [durationMin, durationMax].
 * Évite les clips trop courts (13s) ou invalides (0s).
 */
export function extendSegmentRangeToMeetDuration(
  segments,
  iStart,
  iEnd,
  durationMin,
  durationMax,
  pauseBoundaryIndexes,
  cleanRadius = 5
) {
  if (!segments.length) return { iStart: 0, iEnd: 0 };
  let start = segments[iStart].start;
  let end = segments[iEnd].end;
  let dur = end - start;

  if (dur >= durationMin && dur <= durationMax) return { iStart, iEnd };

  if (dur < durationMin) {
    while (dur < durationMin && (iStart > 0 || iEnd < segments.length - 1)) {
      const canExtendStart = iStart > 0;
      const canExtendEnd = iEnd < segments.length - 1;
      let nextStart = iStart;
      let nextEnd = iEnd;
      if (canExtendStart && canExtendEnd) {
        const addStartDur = segments[iStart - 1].end - segments[iStart - 1].start;
        const addEndDur = segments[iEnd + 1].end - segments[iEnd + 1].start;
        if (addStartDur >= addEndDur) nextStart = iStart - 1;
        else nextEnd = iEnd + 1;
      } else if (canExtendStart) {
        nextStart = iStart - 1;
      } else if (canExtendEnd) {
        nextEnd = iEnd + 1;
      } else {
        break;
      }
      const nextDur = segments[nextEnd].end - segments[nextStart].start;
      if (nextDur > durationMax) break;
      iStart = nextStart;
      iEnd = nextEnd;
      start = segments[iStart].start;
      end = segments[iEnd].end;
      dur = nextDur;
    }
  }
  if (!isCleanBoundary(segments, iEnd, pauseBoundaryIndexes) || !isIdeaClosedAt(segments, iEnd)) {
    const iEndBeforeSeek = iEnd;
    let found = false;
    const maxIdx = Math.min(segments.length - 1, iEndBeforeSeek + cleanRadius);
    // D'abord une fin d'idée, sinon une simple fin de phrase.
    for (const requireIdea of [true, false]) {
      if (found) break;
      for (let candidate = iEndBeforeSeek; candidate <= maxIdx; candidate++) {
        const nextDur = segments[candidate].end - segments[iStart].start;
        if (nextDur < durationMin || nextDur > durationMax) continue;
        if (!isCleanBoundary(segments, candidate, pauseBoundaryIndexes)) continue;
        if (requireIdea && !isIdeaClosedAt(segments, candidate)) continue;
        iEnd = candidate;
        dur = nextDur;
        found = true;
        break;
      }
    }
    if (!found) {
      iEnd = iEndBeforeSeek;
    }
    start = segments[iStart].start;
    end = segments[iEnd].end;
    dur = end - start;
    if (found) {
      console.log(`[CLEAN-SEEK] found clean end at iEnd=${iEnd} dur=${dur.toFixed(1)}s`);
    } else {
      console.log(`[CLEAN-SEEK] no clean end found in window, kept iEnd=${iEnd}`);
    }
  }
  if (dur > durationMax) {
    // Every pass must shrink the index range. Without that invariant, a long
    // span with no clean boundary can retry the exact same pair forever and
    // block Node's event loop (including the lightweight duration endpoint).
    let trimSteps = 0;
    const maxTrimSteps = Math.max(1, iEnd - iStart + 1);
    while (dur > durationMax && iStart < iEnd && trimSteps < maxTrimSteps) {
      const previousStart = iStart;
      const previousEnd = iEnd;
      const trimStart = segments[iStart].end - segments[iStart].start;
      const trimEnd = segments[iEnd].end - segments[iEnd].start;
      if (trimStart <= trimEnd) {
        // Réduire par le début comme avant
        iStart++;
        start = segments[iStart].start;
      } else {
        // Réduire par la fin, en s'assurant que le nouveau iEnd tombe sur une fin de phrase propre
        const originalIEnd = iEnd;
        let candidate = iEnd - 1;
        let foundClean = false;
        while (candidate > iStart) {
          if (
            isCleanBoundary(segments, candidate, pauseBoundaryIndexes) &&
            isIdeaClosedAt(segments, candidate)
          ) {
            iEnd = candidate;
            end = segments[iEnd].end;
            foundClean = true;
            break;
          }
          candidate--;
        }
        if (!foundClean) {
          candidate = originalIEnd - 1;
          while (candidate > iStart) {
            if (isCleanBoundary(segments, candidate, pauseBoundaryIndexes)) {
              iEnd = candidate;
              end = segments[iEnd].end;
              foundClean = true;
              break;
            }
            candidate--;
          }
        }
        if (!foundClean) {
          // A clean end is preferable, but it cannot be a precondition for
          // progress. Keep the nearest earlier segment rather than retrying
          // the same oversize range indefinitely.
          iEnd = Math.max(iStart, originalIEnd - 1);
        }
      }
      start = segments[iStart].start;
      end = segments[iEnd].end;
      dur = end - start;
      trimSteps += 1;
      if (iStart === previousStart && iEnd === previousEnd) break;
    }
  }
  return { iStart, iEnd };
}
