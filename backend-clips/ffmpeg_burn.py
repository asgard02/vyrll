"""Native ffmpeg pass 2: crop + Pillow lab captions + encode."""

from __future__ import annotations

import os
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

import numpy as np

import camera_debug_trace

# #region agent log
def _agent_dbg(hypothesis_id: str, location: str, message: str, data: dict) -> None:
    try:
        import json as _json
        with open(
            "/Users/macbookmae/Projets_Perso/vyrll/.cursor/debug-6e15d6.log",
            "a",
            encoding="utf-8",
        ) as _f:
            _f.write(
                _json.dumps(
                    {
                        "sessionId": "6e15d6",
                        "hypothesisId": hypothesis_id,
                        "location": location,
                        "message": message,
                        "data": data,
                        "timestamp": int(time.time() * 1000),
                    },
                    default=str,
                )
                + "\n"
            )
    except Exception:
        pass
# #endregion


def resolve_render_engine() -> str:
    raw = (os.environ.get("RENDER_ENGINE") or "ffmpeg").strip().lower()
    if raw in ("pillow", "python", "pipe"):
        return "pillow"
    return "ffmpeg"


def even_int(v: float | int) -> int:
    n = int(round(float(v)))
    if n < 2:
        return 2
    return n - (n % 2)


def square_pillarbox(out_w: int, out_h: int, enabled: bool) -> tuple[int, int, int]:
    """1:1 content box inside a 9:16 canvas.

    Returns (content_w, content_h, pad_y). pad_y is the top black bar.
    """
    out_w = even_int(out_w)
    out_h = even_int(out_h)
    if not enabled or out_h <= out_w:
        return out_w, out_h, 0
    side = even_int(min(out_w, out_h))
    pad_y = even_int(max(0, (out_h - side) // 2))
    return side, side, pad_y


def yuv_pre_tail(out_w: int, out_h: int, pad_y: int) -> str:
    pad = f"pad={out_w}:{out_h}:0:{pad_y}:black," if pad_y > 0 else ""
    return f"{pad}format=yuv420p[pre]"


def ass_timestamp(t: float) -> str:
    t = max(0.0, float(t))
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = int(t % 60)
    cs = int(round((t - int(t)) * 100))
    if cs >= 100:
        s += 1
        cs = 0
    if s >= 60:
        m += 1
        s -= 60
    if m >= 60:
        h += 1
        m -= 60
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def hex_to_ass(hex_color: str, alpha: str = "00") -> str:
    h = (hex_color or "#FFFFFF").lstrip("#")
    if len(h) < 6:
        h = "FFFFFF"
    r, g, b = h[0:2], h[2:4], h[4:6]
    return f"&H{alpha}{b}{g}{r}"


def _ass_escape(text: str) -> str:
    return (
        (text or "")
        .replace("\\", r"\\")
        .replace("{", r"(")
        .replace("}", r")")
        .replace("\n", r"\N")
    )


def _font_family_from_path(font_path: str) -> str:
    name = Path(font_path).stem.lower()
    if "anton" in name:
        return "Anton"
    if "montserrat" in name:
        return "Montserrat Black"
    return Path(font_path).stem.replace("-", " ")


def _filter_path(p: str) -> str:
    s = os.path.abspath(p).replace("\\", "/")
    return s.replace(":", r"\:").replace("'", r"\'")


def concat_file_line(path: str) -> str:
    """Return one safely quoted line for an FFmpeg concat-demuxer manifest."""
    escaped = os.path.abspath(path).replace("\\", "/").replace("'", r"'\''")
    return f"file '{escaped}'\n"


def mono_crop_rect(
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
    cx: float,
    cy: float,
    zoom: float,
    eye_y: float = 0.36,
) -> tuple[int, int, int, int]:
    """Source crop (x, y, w, h) matching talk `resize_and_crop_frame`."""
    src_w = max(2, int(src_w))
    src_h = max(2, int(src_h))
    out_w = max(2, int(out_w))
    out_h = max(2, int(out_h))
    ar_src = src_w / src_h
    ar_out = out_w / out_h
    zoom = float(max(1.0, min(1.45, zoom or 1.0)))
    if ar_src > ar_out:
        scale = (out_h / src_h) * zoom
    else:
        scale = (out_w / src_w) * zoom
    crop_w = min(float(src_w), out_w / scale)
    crop_h = min(float(src_h), out_h / scale)
    x = float(cx) * src_w - crop_w / 2.0
    y = float(cy) * src_h - crop_h * float(max(0.28, min(0.50, eye_y)))
    x = max(0.0, min(x, src_w - crop_w))
    y = max(0.0, min(y, src_h - crop_h))
    w = even_int(crop_w)
    h = even_int(crop_h)
    xi = even_int(x)
    yi = even_int(y)
    if xi + w > src_w:
        xi = max(0, src_w - w)
        xi -= xi % 2
    if yi + h > src_h:
        yi = max(0, src_h - h)
        yi -= yi % 2
    return xi, yi, min(w, src_w), min(h, src_h)


def extract_frame_runs(
    mask: np.ndarray | None,
    total_frames: int,
) -> list[tuple[int, int, bool]]:
    """Return exact half-open output-frame runs ``(start, end, is_split)``.

    This is intentionally a lossless conversion of the camera timeline: a
    validated one-frame mono or split decision remains a separate run.  The
    renderer uses these global frame numbers directly after its one and only
    ``fps`` filter, so a transition cannot reset a local frame clock.
    """
    n = max(1, int(total_frames))
    flags = [bool(mask[i]) if mask is not None and i < len(mask) else False for i in range(n)]
    runs: list[tuple[int, int, bool]] = []
    start = 0
    current = flags[0]
    for i in range(1, n):
        if flags[i] != current:
            runs.append((start, i, current))
            start, current = i, flags[i]
    runs.append((start, n, current))
    return runs


def mask_runs(mask: np.ndarray | None, out_fps: float, min_run_sec: float = 0.35) -> list[tuple[float, float, bool]]:
    """Compatibility view of :func:`extract_frame_runs` in seconds.

    ``min_run_sec`` is retained only for callers from older integrations; it
    no longer merges camera states.
    """
    del min_run_sec
    fps = max(1.0, float(out_fps))
    n = len(mask) if mask is not None else 0
    return [(a / fps, b / fps, split) for a, b, split in extract_frame_runs(mask, n)] if n else []


def _sample_track(
    cx: np.ndarray | None,
    cy: np.ndarray | None,
    zoom: np.ndarray | None,
    src_idx: int,
    default_zoom: float,
) -> tuple[float, float, float]:
    if cx is None or cy is None or len(cx) == 0:
        return 0.5, 0.36, default_zoom
    i = int(max(0, min(src_idx, len(cx) - 1)))
    z = default_zoom
    if zoom is not None and i < len(zoom):
        z = float(zoom[i])
    return float(cx[i]), float(cy[i]), z


def shift_blocks(blocks: list, offset: float, duration: float) -> list:
    """Clip-relative blocks → run-relative [0, duration].

    Un mot n'est émis que dans le run qui contient son début.
    """
    out: list = []
    off = float(offset)
    dur = float(duration)
    run_end = off + dur
    for bloc in blocks or []:
        words_out: list = []
        for w in bloc.get("words") or []:
            abs_start = float(w.get("start", 0) or 0)
            if abs_start < off or abs_start >= run_end:
                continue
            ws = abs_start - off
            we = float(w.get("end", abs_start) or abs_start) - off
            words_out.append({**w, "start": ws, "end": min(dur, max(we, ws))})
        if not words_out:
            continue
        b0 = max(0.0, float(bloc.get("bloc_start", 0) or 0) - off)
        b1 = min(dur, float(bloc.get("bloc_end", 0) or 0) - off)
        if b1 <= b0:
            b0 = min(float(w["start"]) for w in words_out)
            b1 = max(float(w["end"]) for w in words_out)
            if b1 <= b0:
                b1 = min(dur, b0 + 0.04)
        out.append({**bloc, "bloc_start": b0, "bloc_end": b1, "words": words_out})
    return out


def build_sendcmd(
    duration: float,
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
    cx: np.ndarray | None,
    cy: np.ndarray | None,
    zoom: np.ndarray | None,
    fps_src: float,
    default_zoom: float,
    eye_y: float,
    track_offset: float = 0.0,
    lock_w: int | None = None,
    lock_h: int | None = None,
    out_fps: float | None = None,
    track_is_output: bool = False,
    clip_start: float = 0.0,
) -> str:
    """Emit pan commands at the exact output frame where a crop changes.

    Crop size remains fixed because changing it at runtime deadlocks FFmpeg.
    ``track_is_output`` makes cx/cy a timeline indexed by output frame; legacy
    source-frame tracks stay supported for callers outside the talk renderer.
    """
    lines: list[str] = []
    last = None
    x0, y0, w0, h0 = mono_crop_rect(
        src_w, src_h, out_w, out_h, 0.5, 0.36, default_zoom, eye_y
    )
    w_fixed = int(lock_w) if lock_w else w0
    h_fixed = int(lock_h) if lock_h else h0
    fps_out = max(1.0, float(out_fps if out_fps and out_fps > 0 else fps_src))
    frame_count = max(1, int(round(max(0.0, duration) * fps_out)))
    global_offset = int(round(max(0.0, float(track_offset)) * fps_out))

    for output_idx in range(frame_count):
        t = output_idx / fps_out
        if track_is_output:
            track_idx = global_offset + output_idx
        else:
            track_idx = int(round((t + float(track_offset)) * max(fps_src, 1.0)))
        ccx, ccy, sampled_zoom = _sample_track(cx, cy, zoom, track_idx, default_zoom)
        x, y, _w, _h = mono_crop_rect(
            src_w, src_h, out_w, out_h, ccx, ccy, default_zoom, eye_y
        )
        x = min(max(0, x - (x % 2)), max(0, src_w - w_fixed))
        y = min(max(0, y - (y % 2)), max(0, src_h - h_fixed))
        x -= x % 2
        y -= y % 2
        xy = (x, y)
        if xy != last:
            lines.append(f"{t:.6f} crop x {x}, crop y {y};")
            last = xy
            output_frame = global_offset + output_idx
            source_time = float(clip_start) + output_frame / fps_out
            source_frame = int(round(source_time * max(float(fps_src), 1.0)))
            _emit_applied_crop(
                output_frame,
                source_frame,
                source_time,
                x,
                y,
                w_fixed,
                h_fixed,
                sampled_zoom,
                default_zoom,
            )
    if not lines:
        lines.append(f"0.0 crop x {x0}, crop y {y0};")
        source_time = float(clip_start) + global_offset / fps_out
        _emit_applied_crop(
            global_offset,
            int(round(source_time * max(float(fps_src), 1.0))),
            source_time,
            x0,
            y0,
            w_fixed,
            h_fixed,
            default_zoom,
            default_zoom,
        )
    return "\n".join(lines) + "\n"


def _emit_applied_crop(
    output_frame: int,
    source_frame: int,
    t: float,
    x: int,
    y: int,
    width: int,
    height: int,
    zoom_source: float,
    zoom_applied: float,
) -> None:
    """Record the crop FFmpeg receives. The size stays the fixed zoom."""
    camera_debug_trace.emit(
        "ffmpeg_crop_applied",
        output_frame=output_frame,
        source_frame=source_frame,
        t=round(float(t), 6),
        crop=[int(x), int(y), int(width), int(height)],
        zoom_source=round(float(zoom_source), 5),
        zoom_applied=round(float(zoom_applied), 5),
    )


def build_center_sendcmd_fixed(
    centers: np.ndarray | None,
    *,
    start_frame: int,
    end_frame: int,
    out_fps: float,
    src_w: int,
    src_h: int,
    crop_w: int,
    crop_h: int,
    eye_y: float,
    fallback: tuple[float, float],
) -> str:
    """Pan a fixed-size crop from per-output-frame camera centres."""
    lines: list[str] = []
    last = None
    for global_frame in range(start_frame, end_frame):
        if centers is not None and global_frame < len(centers):
            cx, cy = float(centers[global_frame, 0]), float(centers[global_frame, 1])
            if not (np.isfinite(cx) and np.isfinite(cy)):
                cx, cy = fallback
        else:
            cx, cy = fallback
        x = int(round(cx * src_w - crop_w * 0.5))
        y = int(round(cy * src_h - crop_h * max(0.28, min(0.50, eye_y))))
        x = min(max(0, x), max(0, src_w - crop_w))
        y = min(max(0, y), max(0, src_h - crop_h))
        x -= x % 2
        y -= y % 2
        if (x, y) != last:
            local_t = (global_frame - start_frame) / max(out_fps, 1.0)
            lines.append(f"{local_t:.6f} crop x {x}, crop y {y};")
            last = (x, y)
    if not lines:
        lines.append("0.000000 crop x 0, crop y 0;")
    return "\n".join(lines) + "\n"


def track_crop_at_output_frame(
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
    cx: np.ndarray | None,
    cy: np.ndarray | None,
    zoom: np.ndarray | None,
    default_zoom: float,
    eye_y: float,
    output_idx: int = 0,
    track_offset: float = 0.0,
    out_fps: float = 24.0,
    track_is_output: bool = False,
    fps_src: float = 24.0,
) -> tuple[int, int, int, int]:
    """Initial crop for a segment, using the same timeline as ``build_sendcmd``."""
    if track_is_output:
        track_idx = int(round(max(0.0, track_offset) * max(out_fps, 1.0))) + output_idx
    else:
        t = output_idx / max(out_fps, 1.0)
        track_idx = int(round((t + float(track_offset)) * max(fps_src, 1.0)))
    ccx, ccy, _sampled_zoom = _sample_track(cx, cy, zoom, track_idx, default_zoom)
    return mono_crop_rect(src_w, src_h, out_w, out_h, ccx, ccy, default_zoom, eye_y)


def log_mono_crop_trace(
    *,
    clip_start: float,
    run_start_frame: int,
    run_end_frame: int,
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
    out_fps: float,
    fps_src: float,
    cx: np.ndarray | None,
    cy: np.ndarray | None,
    zoom: np.ndarray | None,
    default_zoom: float,
    eye_y: float,
    lock_w: int,
    lock_h: int,
) -> None:
    """Trace the three output frames around the known mono framing incident.

    This is intentionally diagnostic-only.  It shares the sendcmd arithmetic
    so the logged crop is the crop FFmpeg receives, rather than a convenient
    but different preview calculation.
    """
    fps = max(float(out_fps), 1.0)
    center = int(round(15.0 * fps))
    for output_frame in (center - 1, center, center + 1):
        if output_frame < run_start_frame or output_frame >= run_end_frame:
            continue
        track_idx = output_frame
        target_x, target_y, _target_zoom = _sample_track(
            cx, cy, zoom, track_idx, default_zoom
        )
        calc_x, calc_y, calc_w, calc_h = mono_crop_rect(
            src_w, src_h, out_w, out_h, target_x, target_y, default_zoom, eye_y
        )
        applied_x = min(max(0, calc_x - (calc_x % 2)), max(0, src_w - lock_w))
        applied_y = min(max(0, calc_y - (calc_y % 2)), max(0, src_h - lock_h))
        applied_x -= applied_x % 2
        applied_y -= applied_y % 2
        run_time = (output_frame - run_start_frame) / fps
        clip_time = output_frame / fps
        source_time = float(clip_start) + clip_time
        source_frame = int(round(source_time * max(float(fps_src), 1.0)))
        print(
            f"[MONO-CROP-TRACE] output_frame={output_frame} source_frame={source_frame} "
            f"clip_time={clip_time:.3f}s source_time={source_time:.3f}s "
            f"track_target=({target_x:.4f},{target_y:.4f}) "
            f"calculated_crop={calc_x}:{calc_y}:{calc_w}:{calc_h} "
            f"applied_crop={applied_x}:{applied_y}:{lock_w}:{lock_h} "
            f"ffmpeg_sendcmd='{run_time:.6f} crop x {applied_x}, crop y {applied_y};'",
            flush=True,
        )


def caption_layout_for_run(is_split: bool, gated_layout: str = "split_vertical") -> str:
    """Hybrid clips: only stacked segments use split ASS (80px / top). Mono stays 96px / bottom."""
    if not is_split:
        return "normal"
    if gated_layout == "visio_split":
        return "visio_split"
    return "split_vertical"


# Pillow primary sizes @ 1080 (mono, split). Used for layout / MarginV.
_ASS_FONTSIZE = {
    "impact": (132, 96),
    "karaoke": (96, 80),
    "ocean": (96, 80),
    "berry": (96, 80),
    "boxed": (96, 80),
    "highlight": (96, 80),
    "neon": (92, 80),
    "sunset": (96, 80),
    "minimal": (78, 72),
    "slate": (78, 72),
}


def ass_layout_fontsize(style: str, layout_mode: str, out_w: int = 1080) -> int:
    """Pillow / lab size. PlayRes 1080 → Fontsize is pixels; do not inflate Impact."""
    split = layout_mode in ("split_vertical", "visio_split", "stream_stack")
    mono_fs, split_fs = _ASS_FONTSIZE.get((style or "").strip().lower(), (96, 80))
    base_fs = split_fs if split else mono_fs
    return max(48, int(round(base_fs * (out_w / 1080.0))))


def ass_fontsize_for_style(style: str, layout_mode: str, out_w: int = 1080) -> int:
    return ass_layout_fontsize(style, layout_mode, out_w)


def ass_side_margin(style: str, out_w: int = 1080) -> int:
    if (style or "").strip().lower() == "impact":
        import render_subtitles as rs

        margin_x, _budget = rs.impact_fit_budget(out_w)
        return max(40, int(margin_x))
    return 40


def ass_impact_fontsize(layout_mode: str, out_w: int = 1080) -> int:
    return ass_fontsize_for_style("impact", layout_mode, out_w)


def ass_karaoke_fontsize(layout_mode: str, out_w: int = 1080) -> int:
    return ass_fontsize_for_style("karaoke", layout_mode, out_w)


def ass_split_margin_v(
    out_h: int,
    fontsize: int,
    outline_w: int,
    max_lines: int = 2,
    layout_mode: str = "split_vertical",
) -> int:
    """Alignment 8 MarginV: keep the whole caption block above the stacked seam."""
    import render_subtitles as rs

    seam = int(rs.stacked_seam_y(layout_mode, out_h))
    line_h = max(fontsize + 8, int(round(fontsize * 1.28)))
    block_h = max(1, max_lines) * line_h + max(0, outline_w)
    pad = max(12, int(round(out_h * 0.012)))
    return max(24, seam - block_h - pad)


def _ass_impact_event_text(
    lines: list[list[dict]],
    active_word: dict | None,
    fontsize: int,
    active: str,
    inactive: str,
) -> str:
    """Pillow wrap + fitted \\fs. \\blur softens libass's hard outline vs the lab."""
    line_strs: list[str] = []
    for line in lines:
        segs: list[str] = []
        for ow in line:
            tok = _ass_escape(str(ow.get("word") or ""))
            if not tok:
                continue
            if active_word is not None and ow is active_word:
                segs.append(
                    f"{{\\fscx114\\fscy114\\c{active}}}{tok}"
                    f"{{\\fscx100\\fscy100\\c{inactive}}}"
                )
            else:
                segs.append(tok)
        if segs:
            line_strs.append(" ".join(segs))
    body = r"\N".join(line_strs)
    return f"{{\\fs{int(fontsize)}\\blur0.5}}{body}"


def offset_y_px(frac: float | None, out_h: int) -> int:
    """Normalized caption/hook Y offset → pixels. Positive is down."""
    try:
        f = float(frac or 0)
    except (TypeError, ValueError):
        f = 0.0
    f = max(-0.28, min(0.28, f))
    return int(round(f * max(1, int(out_h))))


def generate_ass(
    blocks: list,
    duration: float,
    out_w: int,
    out_h: int,
    style: str,
    font_path: str,
    hook_text: str | None = None,
    hook_duration: float = 3.0,
    layout_mode: str = "normal",
    colors: dict | None = None,
    caption_offset_y: float = 0.0,
    hook_offset_y: float = 0.0,
) -> str:
    import render_subtitles as rs

    colors = colors or rs.STYLE_COLORS.get(style, rs.STYLE_COLORS["karaoke"])
    active = hex_to_ass(colors.get("active", "#FFD700"))
    inactive = hex_to_ass(colors.get("inactive", "#FFFFFF"))
    outline = hex_to_ass(colors.get("contour", "#000000"))
    resolved_font = rs._resolve_font_path(font_path)
    family = _font_family_from_path(resolved_font)
    variant = rs.STYLE_VARIANTS.get(style, "pill")
    karaoke = variant not in ("minimal",)
    layout_fs = ass_layout_fontsize(style, layout_mode, out_w)
    fontsize = ass_fontsize_for_style(style, layout_mode, out_w)
    outline_w = 10 if variant == "impact" else 8
    wrap_style = "2" if variant == "impact" else "0"
    side_m = ass_side_margin(style, out_w)
    # Impact is already Montserrat Black — fake Bold fattens glyphs past the lab.
    bold = 0 if variant == "impact" else -1
    if layout_mode in ("split_vertical", "visio_split", "stream_stack"):
        align = 8
        if layout_mode == "stream_stack":
            margin_v = max(40, int(round(out_h * (rs.STREAM_STACK_SEAM_Y / 1920.0) - layout_fs)))
        else:
            margin_v = ass_split_margin_v(out_h, layout_fs, outline_w, layout_mode=layout_mode)
        margin_v = max(24, min(margin_v, out_h - 80))
    else:
        align = 2
        margin_v = max(48, int(round(out_h * (1.0 - rs.SAFE_BOTTOM_RATIO))))
    cap_dy = offset_y_px(caption_offset_y, out_h)
    if align == 2:
        margin_v = max(8, margin_v - cap_dy)
    else:
        margin_v = max(8, margin_v + cap_dy)
    hook_margin = max(24, int(out_h * 0.12) + offset_y_px(hook_offset_y, out_h))

    header = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        f"PlayResX: {out_w}\n"
        f"PlayResY: {out_h}\n"
        f"WrapStyle: {wrap_style}\n"
        "ScaledBorderAndShadow: yes\n\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
        "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
        "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
        "Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Default,{family},{fontsize},{inactive},{inactive},{outline},"
        f"&H80000000,{bold},0,0,0,100,100,0,0,1,{outline_w},2,{align},"
        f"{side_m},{side_m},{margin_v},1\n"
        f"Style: Hook,{family},{max(48, int(fontsize * 0.9))},&H00000000,&H00000000,"
        f"&H00FFFFFF,&H00FFFFFF,-1,0,0,0,100,100,0,0,3,10,0,8,40,40,"
        f"{hook_margin},1\n\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )
    events: list[str] = []
    hook = (hook_text or "").strip()
    if hook:
        hd = max(0.4, float(hook_duration or 3.0))
        events.append(
            f"Dialogue: 1,0:00:00.00,{ass_timestamp(hd)},Hook,,0,0,0,,"
            f"{_ass_escape(hook)}"
        )

    for bloc in blocks or []:
        words = list(bloc.get("words") or [])
        if not words:
            continue
        b0 = float(bloc.get("bloc_start", 0) or 0)
        b1 = min(float(bloc.get("bloc_end", b0) or b0), duration)
        if b1 <= b0:
            continue
        if not karaoke:
            text = _ass_escape(" ".join(str(w.get("word") or "") for w in words))
            events.append(
                f"Dialogue: 0,{ass_timestamp(b0)},{ass_timestamp(b1)},Default,,0,0,0,,{text}"
            )
            continue
        impact_fs = fontsize
        impact_lines: list[list[dict]] | None = None
        if variant == "impact":
            impact_fs, impact_lines, _, _ = rs.impact_fit_layout(
                out_w, words, layout_mode, resolved_font
            )
        for i, w in enumerate(words):
            ws = max(b0, float(w.get("start", b0) or b0))
            we = min(b1, float(w.get("end", ws) or ws))
            if i + 1 < len(words):
                nxt = float(words[i + 1].get("start", we) or we)
                we = min(b1, max(we, min(nxt, we + 0.08)))
            else:
                we = b1
            if we <= ws:
                continue
            if variant == "impact" and impact_lines is not None:
                text = _ass_impact_event_text(
                    impact_lines, w, impact_fs, active, inactive
                )
                events.append(
                    f"Dialogue: 0,{ass_timestamp(ws)},{ass_timestamp(we)},Default,,0,0,0,,"
                    f"{text}"
                )
                continue
            parts: list[str] = []
            for j, ow in enumerate(words):
                tok = _ass_escape(str(ow.get("word") or ""))
                if not tok:
                    continue
                if j == i:
                    parts.append(f"{{\\c{active}}}{tok}{{\\c{inactive}}}")
                else:
                    parts.append(tok)
            events.append(
                f"Dialogue: 0,{ass_timestamp(ws)},{ass_timestamp(we)},Default,,0,0,0,,"
                f"{' '.join(parts)}"
            )
    body = header + "\n".join(events) + "\n"
    return body


def _x264_args() -> tuple[str, str, str]:
    preset = (os.environ.get("RENDER_LIBX264_PRESET") or "veryfast").strip() or "veryfast"
    crf = (os.environ.get("RENDER_LIBX264_CRF") or "20").strip() or "20"
    threads = (os.environ.get("RENDER_LIBX264_THREADS") or "6").strip() or "6"
    return preset, crf, threads


def _audio_bitrate() -> str:
    return (os.environ.get("RENDER_AUDIO_BITRATE") or "192k").strip() or "192k"


def clip_budget_timeout_sec(duration: float | None = None) -> float:
    """max(180s, durée × 6 + 60s), plafond 900s. Même formule que le worker Node."""
    raw = (os.environ.get("CLIP_BUDGET_TIMEOUT_SEC") or "").strip()
    if raw:
        try:
            return min(900.0, max(1.0, float(raw)))
        except ValueError:
            pass
    if duration is None:
        return 180.0
    dur = max(0.0, float(duration))
    return min(900.0, max(180.0, dur * 6.0 + 60.0))


def _ffmpeg_timeout_sec(cmd: list[str]) -> float:
    """Kill hung encodes. Budget du clip, pas 8× plafonné à 480s. Sans -t : 180s."""
    dur = None
    for i, tok in enumerate(cmd):
        if tok == "-t" and i + 1 < len(cmd):
            try:
                dur = max(0.0, float(cmd[i + 1]))
            except ValueError:
                dur = None
            break
    if dur is None:
        return clip_budget_timeout_sec(None)
    return clip_budget_timeout_sec(dur)


def _ffmpeg_stall_sec(timeout: float) -> float:
    """No frame=/time= on stderr → deadlocked filter, not a slow encode."""
    return min(25.0, max(12.0, float(timeout) * 0.2))


def _ffmpeg_is_stream_copy(cmd: list[str]) -> bool:
    for i, tok in enumerate(cmd):
        if tok in ("-c", "-c:v", "-codec", "-codec:v") and i + 1 < len(cmd):
            if str(cmd[i + 1]).lower() == "copy":
                return True
    return False


def _run_ffmpeg(cmd: list[str], label: str) -> None:
    if cmd and cmd[0] == "ffmpeg" and "-nostdin" not in cmd:
        cmd = [cmd[0], "-nostdin", *cmd[1:]]
    timeout = _ffmpeg_timeout_sec(cmd)
    stall_sec = (
        timeout if _ffmpeg_is_stream_copy(cmd) else _ffmpeg_stall_sec(timeout)
    )
    print("FFMPEG_CMD:", " ".join(cmd), f"timeout={timeout:.0f}s", flush=True)
    started = time.monotonic()
    proc = subprocess.Popen(
        cmd,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    err_chunks: list[bytes] = []
    state = {"progress": started}

    def drain() -> None:
        assert proc.stderr is not None
        while True:
            chunk = proc.stderr.read(4096)
            if not chunk:
                break
            err_chunks.append(chunk)
            if b"frame=" in chunk or b"time=" in chunk:
                state["progress"] = time.monotonic()

    reader = threading.Thread(target=drain, daemon=True)
    reader.start()
    killed = ""
    try:
        while True:
            rc = proc.poll()
            if rc is not None:
                break
            now = time.monotonic()
            if now - started >= timeout:
                killed = "timeout"
                break
            if now - state["progress"] >= stall_sec:
                killed = "stall"
                break
            time.sleep(0.25)
        if killed:
            proc.kill()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)
    finally:
        reader.join(timeout=5)
        if proc.stderr:
            try:
                proc.stderr.close()
            except OSError:
                pass

    err = b"".join(err_chunks).decode("utf-8", errors="replace")
    print("FFMPEG_STDERR:", err[-4000:], flush=True)
    if killed == "stall":
        raise RuntimeError(
            f"{label} ffmpeg stalled (no frame progress for {stall_sec:.0f}s): {err[-1500:]}"
        )
    if killed == "timeout":
        raise RuntimeError(f"{label} ffmpeg timeout after {timeout:.0f}s: {err[-1500:]}")
    if proc.returncode != 0:
        raise RuntimeError(f"{label} ffmpeg exit {proc.returncode}: {err[-1500:]}")


def _output_codec_args(r_fps: str) -> list[str]:
    preset, crf, threads = _x264_args()
    return [
        "-c:v", "libx264", "-preset", preset, "-crf", crf,
        "-pix_fmt", "yuv420p", "-threads", threads, "-r", r_fps,
        "-c:a", "aac", "-b:a", _audio_bitrate(),
        "-ar", "48000", "-ac", "2", "-profile:a", "aac_low",
        "-shortest", "-movflags", "+faststart",
    ]


def build_ffmpeg_encode_cmd(
    video_path: str,
    start: float,
    duration: float,
    output_path: str,
    filter_complex: str,
    map_v: str,
    extra_inputs: list[str] | None = None,
    clean_output: str | None = None,
    clean_map: str | None = None,
    out_fps: float = 24.0,
    seek_mode: str = "fast",
) -> list[str]:
    """Build an encoder command with an explicit seek policy.

    Camera layout runs are short and must start on their exact first frame, so
    they use an explicit accurate input seek (``accurate``). Long source
    extraction can retain the fast input seek used by the throughput path.
    """
    r_fps = f"{out_fps:.3f}".rstrip("0").rstrip(".")
    extra = list(extra_inputs or [])
    codec = _output_codec_args(r_fps)
    ss = max(0.0, float(start))
    dur = max(0.05, float(duration))
    cmd = ["ffmpeg", "-y", "-nostdin", "-hide_banner"]
    if seek_mode == "accurate":
        # Input-side accurate seek: ffmpeg decodes from the previous keyframe
        # and discards until ``ss``. Keep it scoped to input 0; placing -ss
        # after the video input would make it bind to the next caption input.
        cmd += ["-ss", f"{ss:.6f}", "-accurate_seek", "-i", video_path]
    else:
        cmd += ["-ss", f"{ss:.3f}", "-i", video_path]
    cmd += [
        *extra,
        # Output-scoped duration remains after all inputs so an image/ASS input
        # cannot steal it. This gives every hybrid run exactly its timeline
        # frame interval before concat.
        "-t", f"{dur:.6f}",
        "-filter_complex", filter_complex,
        "-map", map_v, "-map", "0:a:0?",
        *codec,
        output_path,
    ]
    if clean_output and clean_map:
        cmd.extend([
            # -t applies to one output file only; repeat it for the clean
            # branch so copy-concat cannot append frames beyond this run.
            "-t", f"{dur:.6f}",
            "-map", clean_map, "-map", "0:a:0?",
            *codec,
            clean_output,
        ])
    return cmd


def _encode_filter(
    video_path: str,
    start: float,
    duration: float,
    output_path: str,
    filter_complex: str,
    map_v: str,
    extra_inputs: list[str] | None = None,
    clean_output: str | None = None,
    clean_map: str | None = None,
    out_fps: float = 24.0,
    seek_mode: str = "fast",
) -> None:
    want_clean = bool(clean_output and clean_map)
    cmd = build_ffmpeg_encode_cmd(
        video_path,
        start,
        duration,
        output_path,
        filter_complex,
        map_v,
        extra_inputs=extra_inputs,
        clean_output=clean_output if want_clean else None,
        clean_map=clean_map if want_clean else None,
        out_fps=out_fps,
        seek_mode=seek_mode,
    )
    _run_ffmpeg(cmd, "main+clean" if want_clean else "main")


def _is_ffmpeg_hang(exc: BaseException) -> bool:
    msg = str(exc).lower()
    return "stalled" in msg or "timeout after" in msg


def _talk_crop_vf(
    out_fps: float,
    w: int,
    h: int,
    x: int,
    y: int,
    scale_w: int,
    scale_h: int,
    pre_tail: str,
    cap_f: str,
    cmd_path: str | None = None,
) -> str:
    send = f"sendcmd=f='{_filter_path(cmd_path)}'," if cmd_path else ""
    return (
        f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.3f},{send}"
        f"crop={w}:{h}:{x}:{y},scale={scale_w}:{scale_h}:flags=lanczos,"
        f"{pre_tail};{cap_f}"
    )


def _encode_sendcmd_or_static(
    video_path: str,
    start: float,
    duration: float,
    output_path: str,
    vf_sendcmd: str,
    vf_static: str,
    map_v: str,
    extra_inputs: list[str] | None = None,
    clean_output: str | None = None,
    clean_map: str | None = None,
    out_fps: float = 24.0,
    seek_mode: str = "fast",
) -> None:
    try:
        _encode_filter(
            video_path, start, duration, output_path, vf_sendcmd, map_v,
            extra_inputs=extra_inputs,
            clean_output=clean_output, clean_map=clean_map, out_fps=out_fps,
            seek_mode=seek_mode,
        )
    except RuntimeError as exc:
        if not _is_ffmpeg_hang(exc):
            raise
        print("[RENDER] sendcmd ffmpeg stalled — retry static crop", flush=True)
        _encode_filter(
            video_path, start, duration, output_path, vf_static, map_v,
            extra_inputs=extra_inputs,
            clean_output=clean_output, clean_map=clean_map, out_fps=out_fps,
            seek_mode=seek_mode,
        )


def _subs_filter(ass_path: str, fonts_dir: str) -> str:
    return f"subtitles='{_filter_path(ass_path)}':fontsdir='{_filter_path(fonts_dir)}'"


_HAS_SUBTITLES_FILTER: bool | None = None


def ffmpeg_has_subtitles_filter() -> bool:
    global _HAS_SUBTITLES_FILTER
    if _HAS_SUBTITLES_FILTER is None:
        proc = subprocess.run(
            ["ffmpeg", "-hide_banner", "-filters"],
            capture_output=True,
            text=True,
        )
        blob = f"{proc.stdout or ''}{proc.stderr or ''}"
        _HAS_SUBTITLES_FILTER = (
            " subtitles " in blob
            or "\nsubtitles " in blob
            or "\nass " in blob
            or " ass " in blob
        )
        print(
            f"[CAPTIONS] ffmpeg libass/subtitles="
            f"{'yes' if _HAS_SUBTITLES_FILTER else 'no'}",
            flush=True,
        )
    return bool(_HAS_SUBTITLES_FILTER)


def _word_spans(blocks: list, duration: float, karaoke: bool) -> list[tuple[float, float, dict, dict | None]]:
    spans: list[tuple[float, float, dict, dict | None]] = []
    for bloc in blocks or []:
        words = list(bloc.get("words") or [])
        if not words:
            continue
        b0 = float(bloc.get("bloc_start", 0) or 0)
        b1 = min(float(bloc.get("bloc_end", b0) or b0), duration)
        if b1 <= b0:
            continue
        if not karaoke:
            spans.append((b0, b1, bloc, None))
            continue
        for i, w in enumerate(words):
            ws = max(b0, float(w.get("start", b0) or b0))
            we = min(b1, float(w.get("end", ws) or ws))
            if i + 1 < len(words):
                nxt = float(words[i + 1].get("start", we) or we)
                we = min(b1, max(we, min(nxt, we + 0.08)))
            else:
                we = b1
            if we > ws:
                spans.append((ws, we, bloc, w))
    return spans


def _save_rgba_png(path: str, arr: np.ndarray) -> None:
    from PIL import Image

    # Default compress_level=6 on a 1080×1920 RGBA still is the reburn bottleneck
    # (~1s+/file). Fast zlib is visually identical for overlays.
    Image.fromarray(arr, mode="RGBA").save(
        path, format="PNG", compress_level=1, optimize=False
    )


def _even_union_rect(
    y0: int, y1: int, x0: int, x1: int, frame_h: int, frame_w: int
) -> tuple[int, int, int, int]:
    y0 = max(0, y0)
    x0 = max(0, x0)
    y1 = min(frame_h, max(y0 + 1, y1))
    x1 = min(frame_w, max(x0 + 1, x1))
    if (y1 - y0) % 2:
        if y1 < frame_h:
            y1 += 1
        elif y0 > 0:
            y0 -= 1
    if (x1 - x0) % 2:
        if x1 < frame_w:
            x1 += 1
        elif x0 > 0:
            x0 -= 1
    return y0, y1, x0, x1


def build_lab_caption_concat(
    tmp: str,
    blocks: list,
    duration: float,
    out_w: int,
    out_h: int,
    style: str,
    font_path: str,
    layout_mode: str,
    box_width: float = 0.0,
    scale: float = 1.0,
) -> tuple[str | None, int, int, int, int]:
    """Same Pillow frames as the subtitle lab → one concat stills list.

    PNG stills are cropped to the caption bbox (not full 1080×1920). Overlay
    offset is (ox, oy). Returns (concat_path, unique_pngs, pieces, ox, oy).
    concat_path is None when there is nothing to burn.
    """
    import render_subtitles as rs
    from hashlib import sha1

    dur = max(0.05, float(duration))
    karaoke = rs.STYLE_VARIANTS.get(style, "pill") not in (
        "minimal",
        "bubble",
        "bold",
        "editorial",
        "serif",
    )

    crops: dict[str, tuple[np.ndarray, int, int, int, int]] = {}
    events: list[tuple[float, float, str]] = []
    union: list[int] | None = None
    t_gen = time.monotonic()
    frame_cache: dict[tuple[int, int], str | None] = {}
    n_spans = 0

    for t0, t1, bloc, active in _word_spans(blocks, dur, karaoke):
        n_spans += 1
        if n_spans == 1 or n_spans % 40 == 0:
            print(f"[CAPTIONS] render {n_spans}…", flush=True)
        if t1 <= t0:
            continue
        cache_key = (id(bloc), id(active) if active is not None else 0)
        digest = frame_cache.get(cache_key)
        if cache_key not in frame_cache:
            overlay = rs.render_subtitle_frame(
                out_w, out_h, bloc, active, style, font_path, layout_mode=layout_mode,
                box_width=box_width or None, scale=scale,
            )
            if overlay is None or overlay.ndim != 3 or overlay.shape[2] < 4:
                frame_cache[cache_key] = None
                continue
            bbox = rs.overlay_alpha_bbox(overlay)
            if bbox is None:
                frame_cache[cache_key] = None
                continue
            y0, y1, x0, x1 = bbox
            crop = np.ascontiguousarray(overlay[y0:y1, x0:x1])
            digest = sha1(crop.tobytes()).hexdigest()[:16]
            if digest not in crops:
                crops[digest] = (crop, y0, y1, x0, x1)
            frame_cache[cache_key] = digest
        if not digest:
            continue
        _crop, y0, y1, x0, x1 = crops[digest]
        events.append((float(t0), float(t1), digest))
        if union is None:
            union = [y0, y1, x0, x1]
        else:
            union[0] = min(union[0], y0)
            union[1] = max(union[1], y1)
            union[2] = min(union[2], x0)
            union[3] = max(union[3], x1)

    if not events or union is None:
        return None, 0, 0, 0, 0

    uy0, uy1, ux0, ux1 = _even_union_rect(*union, out_h, out_w)
    uh, uw = uy1 - uy0, ux1 - ux0
    empty = np.zeros((uh, uw, 4), dtype=np.uint8)
    empty_png = os.path.join(tmp, "ov-empty.png")
    _save_rgba_png(empty_png, empty)

    png_by_digest: dict[str, str] = {}
    for digest, (crop, y0, y1, x0, x1) in crops.items():
        canvas = np.zeros((uh, uw, 4), dtype=np.uint8)
        yy, xx = y0 - uy0, x0 - ux0
        canvas[yy : yy + crop.shape[0], xx : xx + crop.shape[1]] = crop
        path = os.path.join(tmp, f"ov-{digest}.png")
        _save_rgba_png(path, canvas)
        png_by_digest[digest] = path

    events.sort(key=lambda e: e[0])
    pieces: list[tuple[float, float, str]] = []

    def _push(t0: float, t1: float, png: str) -> None:
        t0 = max(0.0, min(dur, t0))
        t1 = max(t0, min(dur, t1))
        if t1 - t0 < 0.02:
            return
        if pieces and pieces[-1][2] == png and t0 <= pieces[-1][1] + 0.01:
            a, _, p = pieces[-1]
            pieces[-1] = (a, t1, p)
        else:
            pieces.append((t0, t1, png))

    cursor = 0.0
    for t0, t1, digest in events:
        png = png_by_digest[digest]
        if t0 > cursor + 0.02:
            _push(cursor, t0, empty_png)
        _push(t0, t1, png)
        cursor = max(cursor, t1)
    pad_end = dur + 0.25
    if cursor < pad_end:
        if pieces and pieces[-1][2] == empty_png:
            a, _, p = pieces[-1]
            pieces[-1] = (a, pad_end, p)
        else:
            pieces.append((cursor, pad_end, empty_png))

    list_path = os.path.join(tmp, "captions.concat")
    lines = ["ffconcat version 1.0\n"]
    for t0, t1, png in pieces:
        lines.append(concat_file_line(png))
        lines.append(f"duration {max(0.04, t1 - t0):.4f}\n")
    lines.append(concat_file_line(pieces[-1][2]))
    Path(list_path).write_text("".join(lines), encoding="utf-8")
    gen_s = time.monotonic() - t_gen
    print(
        f"[CAPTIONS] concat unique={len(png_by_digest)} pieces={len(pieces)} "
        f"bbox={uw}x{uh}+{ux0}+{uy0} gen={gen_s:.1f}s",
        flush=True,
    )
    return list_path, len(png_by_digest), len(pieces), ux0, uy0


def build_png_overlay_inputs(
    tmp: str,
    blocks: list,
    duration: float,
    out_w: int,
    out_h: int,
    style: str,
    font_path: str,
    hook_text: str | None,
    hook_duration: float,
    layout_mode: str,
) -> tuple[list[str], str]:
    """Back-compat wrapper. Production burns `build_lab_caption_concat` instead."""
    _ = (hook_text, hook_duration)
    concat_path, _n_unique, _n_pieces, ox, oy = build_lab_caption_concat(
        tmp, blocks, duration, out_w, out_h, style, font_path, layout_mode
    )
    if not concat_path:
        return [], ""
    extra = ["-f", "concat", "-safe", "0", "-i", concat_path]
    chain = (
        "[1:v]setpts=PTS-STARTPTS,format=rgba[cap];"
        f"[pre][cap]overlay={ox}:{oy}:eof_action=pass:format=auto[vout]"
    )
    return extra, chain


def _caption_stage(
    tmp: str,
    *,
    duration: float,
    out_w: int,
    out_h: int,
    style: str,
    font_path: str,
    fonts_dir: str,
    blocks: list,
    hook_text: str | None,
    hook_duration: float,
    layout_mode: str,
    want_clean: bool,
    hook_style: str = "actuel",
    overlay_y: int = 0,
    caption_dy: int = 0,
    hook_dy: int = 0,
    hook_scale: float = 1.0,
    hook_offset_x: float = 0.0,
    hook_box_width: float = 0.0,
    caption_scale: float = 1.0,
    caption_box_width: float = 0.0,
    caption_dx: int = 0,
    input_index_start: int = 1,
) -> tuple[str, list[str], str, str | None]:
    """From labeled [pre] video → [vout] (+ optional [clean]).

    Burns the same Pillow frames as preview_subtitles.py. A concat stills
    track is one extra input — N PNG overlays freeze ffmpeg.
    """
    import render_subtitles as rs
    from PIL import Image

    extra: list[str] = []
    # Input 0 is the source video. Hybrid rendering puts all run caption
    # inputs in one FFmpeg invocation, so each stage receives its own first
    # input index instead of assuming it is always 1.
    nxt = int(input_index_start)
    hd = 0.0
    variant = rs.STYLE_VARIANTS.get(style, "pill")

    concat_path, n_unique, n_pieces, ox, oy = build_lab_caption_concat(
        tmp, blocks, duration, out_w, out_h, style, font_path, layout_mode,
        box_width=caption_box_width, scale=caption_scale,
    )
    cap_prep = ""
    cap_idx: int | None = None
    if concat_path:
        extra.extend(["-f", "concat", "-safe", "0", "-i", concat_path])
        cap_idx = nxt
        nxt += 1
        cap_prep = (
            f"[{cap_idx}:v]setpts=PTS-STARTPTS,format=rgba,setsar=1[cap]"
        )

    hook = (hook_text or "").strip()
    hook_idx: int | None = None
    if hook:
        overlay = rs.render_hook_title_card(
            out_w, out_h, hook, font_path, variant=rs.normalize_hook_style(hook_style),
            scale=hook_scale, offset_x=hook_offset_x,
            box_width=hook_box_width or None,
        )
        if overlay is not None:
            png = os.path.join(tmp, "hook.png")
            Image.fromarray(overlay).save(png)
            hd = max(0.4, float(hook_duration or 3.0))
            extra.extend([
                "-loop", "1",
                "-t", f"{max(0.05, float(duration)):.3f}",
                "-i", png,
            ])
            hook_idx = nxt
            nxt += 1
            print(f"[HOOK] pillow title card {hd:.1f}s — {hook[:80]!r}", flush=True)

    print(
        f"[CAPTIONS] engine=pillow-lab style={style} variant={variant} "
        f"layout_mode={layout_mode} unique={n_unique} pieces={n_pieces} "
        f"dur={duration:.2f}s fonts_dir={fonts_dir}",
        flush=True,
    )

    layers: list[str] = []
    if cap_prep:
        layers.append(cap_prep)
    if want_clean:
        src = "ps"
        layers.append("[pre]split=2[ps][clean]")
    else:
        src = "pre"
    cap_y = int(oy) + int(overlay_y or 0) + int(caption_dy or 0)
    cap_x = int(ox) + int(caption_dx or 0)
    hook_y = int(overlay_y or 0) + int(hook_dy or 0)
    if cap_idx is not None:
        out_lab = "sc" if hook_idx is not None else "vout"
        layers.append(
            f"[{src}][cap]overlay={cap_x}:{cap_y}:eof_action=pass:format=auto[{out_lab}]"
        )
        src = out_lab
    if hook_idx is not None:
        layers.append(
            f"[{src}][{hook_idx}:v]overlay=0:{hook_y}:format=auto:"
            f"enable='between(t,0.000,{hd:.3f})'[vout]"
        )
        src = "vout"
    if src != "vout":
        layers.append(f"[{src}]null[vout]")
    graph = ";".join(layers)
    if want_clean:
        return graph, extra, "[vout]", "[clean]"
    return graph, extra, "[vout]", None


def _split_lock_at(
    lock_top: np.ndarray | None,
    lock_bot: np.ndarray | None,
    t: float,
    out_fps: float,
    face_positions: list,
) -> tuple[tuple[float, float], tuple[float, float]]:
    def _from_faces() -> tuple[tuple[float, float], tuple[float, float]]:
        if len(face_positions) >= 2:
            a = (float(face_positions[0].get("cx", 0.35)), float(face_positions[0].get("cy", 0.32)))
            b = (float(face_positions[1].get("cx", 0.65)), float(face_positions[1].get("cy", 0.32)))
            if a[0] <= b[0]:
                return a, b
            return b, a
        return (0.35, 0.32), (0.65, 0.32)

    if lock_top is None or lock_bot is None or len(lock_top) == 0:
        return _from_faces()
    i = int(max(0, min(round(t * out_fps), len(lock_top) - 1)))
    tx, ty = float(lock_top[i, 0]), float(lock_top[i, 1])
    bx, by = float(lock_bot[i, 0]), float(lock_bot[i, 1])
    if not (np.isfinite(tx) and np.isfinite(ty) and np.isfinite(bx) and np.isfinite(by)):
        return _from_faces()
    return (tx, ty), (bx, by)


def _relabel_caption_graph(graph: str, run_index: int) -> str:
    """Give a caption stage unique pads before joining it to a large graph."""
    # _caption_stage is also used for a one-run graph, where short internal
    # labels are convenient.  A hybrid graph has one stage per run, however:
    # every pad (including the temporary caption and split pads) must be
    # distinct or FFmpeg can connect a later run to an earlier one.
    labels = {
        "pre": f"pre{run_index}",
        "vout": f"burn{run_index}",
        "clean": f"clean{run_index}",
        "cap": f"cap{run_index}",
        "ps": f"ps{run_index}",
        "sc": f"sc{run_index}",
    }
    for old, new in labels.items():
        graph = graph.replace(f"[{old}]", f"[{new}]")
    return graph


def _encode_hybrid_timeline(
    *,
    video_path: str,
    start: float,
    duration: float,
    total_frames: int,
    runs: list[tuple[int, int, bool]],
    output_path: str,
    clean_output: str | None,
    blocks: list,
    style: str,
    font_path: str,
    fonts_dir: str,
    out_w: int,
    out_h: int,
    out_fps: float,
    src_w: int,
    src_h: int,
    fps_src: float,
    cx_smooth: np.ndarray | None,
    cy_smooth: np.ndarray | None,
    zoom_smooth: np.ndarray | None,
    split_lock_top: np.ndarray | None,
    split_lock_bot: np.ndarray | None,
    face_positions: list,
    hook_text: str | None,
    hook_duration: float,
    hook_style: str,
    gated_layout: str,
    caption_dy: int,
    hook_dy: int,
    hook_offset_x: float,
    hook_scale: float,
    hook_box_width: float,
    tmp: str,
    montage_plan: dict | None = None,
) -> None:
    """Encode all mono/split runs from one normalized FFmpeg frame timeline."""
    import render_subtitles as rs

    default_zoom = float(rs.MONO_FACE_ZOOM)
    graph: list[str] = [
        # Keep this as the sole fps conversion. Every subsequent trim refers to
        # these output frames, not to a run-local copy of the source clock.
        f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.6f},trim=end_frame={total_frames},"
        f"setpts=PTS-STARTPTS[base]",
        f"[base]split={len(runs)}" + "".join(f"[run{i}]" for i in range(len(runs))),
    ]
    montage_broll = _montage_broll_items(montage_plan, duration) if montage_plan else []
    montage_sfx = _montage_sfx_items(montage_plan, duration) if montage_plan else []
    extra_inputs: list[str] = []
    # A hybrid run has its own local clock. Give every intersecting run a
    # separate input so a B-roll can cross a camera cut without reusing an
    # already-consumed filter pad or restarting its visible action.
    broll_inputs: dict[tuple[int, int], int] = {}
    next_input = 1
    for run_idx, (start_frame, end_frame, _is_split) in enumerate(runs):
        run_start = start_frame / out_fps
        run_end = end_frame / out_fps
        for bidx, item in enumerate(montage_broll):
            if item["end"] <= run_start or item["start"] >= run_end:
                continue
            broll_inputs[(run_idx, bidx)] = next_input
            extra_inputs.extend(["-i", item["path"]])
            next_input += 1
    sfx_input_start = next_input
    for item in montage_sfx:
        extra_inputs.extend(["-i", item["path"]])
    next_input = sfx_input_start + len(montage_sfx)

    for i, (start_frame, end_frame, is_split) in enumerate(runs):
        run_frames = end_frame - start_frame
        run_duration = run_frames / out_fps
        run_start = start_frame / out_fps
        cap_dir = os.path.join(tmp, f"cap-{i}")
        os.makedirs(cap_dir, exist_ok=True)
        layout = caption_layout_for_run(is_split, gated_layout)
        run_cap, run_extra, _run_map, _run_clean_map = _caption_stage(
            cap_dir,
            duration=run_duration,
            out_w=out_w,
            out_h=out_h,
            style=style,
            font_path=font_path,
            fonts_dir=fonts_dir,
            blocks=shift_blocks(blocks, run_start, run_duration),
            hook_text=hook_text if i == 0 else None,
            hook_duration=hook_duration,
            hook_style=hook_style,
            layout_mode=layout,
            want_clean=bool(clean_output),
            caption_dy=caption_dy,
            hook_dy=hook_dy if i == 0 else 0,
            hook_scale=hook_scale,
            hook_offset_x=hook_offset_x,
            hook_box_width=hook_box_width,
            input_index_start=next_input,
        )
        next_input += sum(1 for token in run_extra if token == "-i")
        extra_inputs.extend(run_extra)
        graph.append(f"[run{i}]trim=start_frame={start_frame}:end_frame={end_frame},setpts=PTS-STARTPTS[r{i}]")

        if is_split:
            (tx, ty), (bx, by) = _split_lock_at(
                split_lock_top, split_lock_bot,
                start_frame / out_fps, out_fps, face_positions,
            )
            split_zoom_applied = None
            if gated_layout == "visio_split":
                left, right = sorted(((tx, ty), (bx, by)), key=lambda point: point[0])
                top_h, bot_h = rs.visio_panel_heights(out_h, 0)
                x1, y1, w1, h1 = rs.visio_tile_crop_rect(src_w, src_h, out_w, top_h, left[0], left[1], "left")
                x2, y2, w2, h2 = rs.visio_tile_crop_rect(src_w, src_h, out_w, bot_h, right[0], right[1], "right")
                x1, y1, w1, h1 = even_int(x1), even_int(y1), even_int(w1), even_int(h1)
                x2, y2, w2, h2 = even_int(x2), even_int(y2), even_int(w2), even_int(h2)
                seam_x = even_int(src_w * rs.VISIO_SEAM_X)
                if x1 + w1 > seam_x:
                    w1 = even_int(max(2, seam_x - x1))
                if x2 < seam_x:
                    w2 = even_int(max(2, x2 + w2 - seam_x))
                    x2 = seam_x
                top_pos, bot_pos = left, right
            else:
                top_h = even_int(rs.SPLIT_TOP_H * (out_h / 1920.0))
                bot_h = even_int(out_h - top_h)
                # One shared, conservative zoom for the shot; pan positions
                # remain dynamic on every output frame through sendcmd.
                zt = float(rs.split_shared_zoom(tx, bx))
                if split_lock_top is not None and split_lock_bot is not None:
                    for fi in range(start_frame, min(end_frame, len(split_lock_top))):
                        fx1, fx2 = float(split_lock_top[fi, 0]), float(split_lock_bot[fi, 0])
                        if np.isfinite(fx1) and np.isfinite(fx2):
                            zt = min(zt, float(rs.split_shared_zoom(fx1, fx2)))
                split_zoom_applied = zt
                x1, y1, w1, h1 = mono_crop_rect(src_w, src_h, out_w, top_h, tx, ty, zt, 0.36)
                x2, y2, w2, h2 = mono_crop_rect(src_w, src_h, out_w, bot_h, bx, by, zt, 0.40)
                top_pos, bot_pos = (tx, ty), (bx, by)
            print(
                f"[CAMERA-RUN] frames={start_frame}:{end_frame} mode=split "
                f"top=({top_pos[0]:.3f},{top_pos[1]:.3f}) bottom=({bot_pos[0]:.3f},{bot_pos[1]:.3f})",
                flush=True,
            )
            split_trace = (
                f"{{\"stage\":\"ffmpeg_crop_init\",\"run\":{i},"
                f"\"mode\":\"split\",\"output_frames\":[{start_frame},{end_frame}],"
                f"\"source_time\":[{start:.4f},{start + run_start + run_duration:.4f}],"
                f"\"top_crop\":[{x1},{y1},{w1},{h1}],\"bottom_crop\":[{x2},{y2},{w2},{h2}],"
                f"\"top_center\":[{top_pos[0]:.5f},{top_pos[1]:.5f}],"
                f"\"bottom_center\":[{bot_pos[0]:.5f},{bot_pos[1]:.5f}],"
                f"\"zoom_applied\":{('null' if split_zoom_applied is None else f'{split_zoom_applied:.4f}')},"
                f"\"dynamic_pan\":{str(gated_layout != 'visio_split').lower()}}}"
            )
            print(f"[CAMTRACE] {split_trace}", flush=True)
            camera_debug_trace.append_json(split_trace)
            if gated_layout == "visio_split":
                top_filter = f"crop={w1}:{h1}:{x1}:{y1}"
                bot_filter = f"crop={w2}:{h2}:{x2}:{y2}"
            else:
                top_cmd = os.path.join(tmp, f"split-top-{i}.txt")
                bot_cmd = os.path.join(tmp, f"split-bottom-{i}.txt")
                Path(top_cmd).write_text(
                    build_center_sendcmd_fixed(
                        split_lock_top,
                        start_frame=start_frame,
                        end_frame=end_frame,
                        out_fps=out_fps,
                        src_w=src_w,
                        src_h=src_h,
                        crop_w=w1,
                        crop_h=h1,
                        eye_y=0.36,
                        fallback=(tx, ty),
                    ),
                    encoding="utf-8",
                )
                Path(bot_cmd).write_text(
                    build_center_sendcmd_fixed(
                        split_lock_bot,
                        start_frame=start_frame,
                        end_frame=end_frame,
                        out_fps=out_fps,
                        src_w=src_w,
                        src_h=src_h,
                        crop_w=w2,
                        crop_h=h2,
                        eye_y=0.40,
                        fallback=(bx, by),
                    ),
                    encoding="utf-8",
                )
                top_filter = f"sendcmd=f='{_filter_path(top_cmd)}',crop={w1}:{h1}:{x1}:{y1}"
                bot_filter = f"sendcmd=f='{_filter_path(bot_cmd)}',crop={w2}:{h2}:{x2}:{y2}"
            graph.append(
                f"[r{i}]split=2[rt{i}][rb{i}];"
                f"[rt{i}]{top_filter},scale={out_w}:{top_h}:flags=lanczos[top{i}];"
                f"[rb{i}]{bot_filter},scale={out_w}:{bot_h}:flags=lanczos[bot{i}];"
                f"[top{i}][bot{i}]vstack=inputs=2,setsar=1,format=yuv420p[{'prebase' if montage_plan else 'pre'}{i}]"
            )
        else:
            x0, y0, w0, h0 = track_crop_at_output_frame(
                src_w, src_h, out_w, out_h, cx_smooth, cy_smooth, zoom_smooth,
                default_zoom, rs.MONO_EYE_Y_IN_FRAME,
                track_offset=run_start, out_fps=out_fps, track_is_output=True, fps_src=fps_src,
            )
            cmd_path = os.path.join(tmp, f"crop-{i}.txt")
            Path(cmd_path).write_text(
                build_sendcmd(
                    run_duration, src_w, src_h, out_w, out_h, cx_smooth, cy_smooth,
                    zoom_smooth, fps_src, default_zoom, rs.MONO_EYE_Y_IN_FRAME,
                    track_offset=run_start, lock_w=w0, lock_h=h0, out_fps=out_fps,
                    track_is_output=True,
                    clip_start=start,
                ), encoding="utf-8",
            )
            mono_cmd_count = sum(1 for line in Path(cmd_path).read_text(encoding="utf-8").splitlines() if line.strip())
            log_mono_crop_trace(
                clip_start=start,
                run_start_frame=start_frame,
                run_end_frame=end_frame,
                src_w=src_w,
                src_h=src_h,
                out_w=out_w,
                out_h=out_h,
                out_fps=out_fps,
                fps_src=fps_src,
                cx=cx_smooth,
                cy=cy_smooth,
                zoom=zoom_smooth,
                default_zoom=default_zoom,
                eye_y=rs.MONO_EYE_Y_IN_FRAME,
                lock_w=w0,
                lock_h=h0,
            )
            cx, cy, zoom_source = _sample_track(cx_smooth, cy_smooth, zoom_smooth, start_frame, default_zoom)
            print(
                f"[CAMERA-RUN] frames={start_frame}:{end_frame} mode=mono "
                f"center=({cx:.3f},{cy:.3f}) crop={x0}:{y0}:{w0}:{h0}",
                flush=True,
            )
            mono_trace = (
                f"{{\"stage\":\"ffmpeg_crop_init\",\"run\":{i},"
                f"\"mode\":\"mono\",\"output_frames\":[{start_frame},{end_frame}],"
                f"\"source_time\":[{start:.4f},{start + run_start + run_duration:.4f}],"
                f"\"target_center\":[{cx:.5f},{cy:.5f}],\"crop\":[{x0},{y0},{w0},{h0}],"
                f"\"zoom_source\":{zoom_source:.4f},\"zoom_applied\":{default_zoom:.4f},"
                f"\"zoom\":{default_zoom:.4f},\"sendcmd_entries\":{mono_cmd_count},"
                f"\"sendcmd_path\":\"{os.path.basename(cmd_path)}\"}}"
            )
            print(f"[CAMTRACE] {mono_trace}", flush=True)
            camera_debug_trace.append_json(mono_trace)
            graph.append(
                f"[r{i}]sendcmd=f='{_filter_path(cmd_path)}',crop={w0}:{h0}:{x0}:{y0},"
                f"scale={out_w}:{out_h}:flags=lanczos,setsar=1,format=yuv420p[{'prebase' if montage_plan else 'pre'}{i}]"
            )
        if montage_plan:
            source = f"prebase{i}"
            for bidx, item in enumerate(montage_broll):
                local_start = max(0.0, item["start"] - run_start)
                local_end = min(run_duration, item["end"] - run_start)
                if local_end <= local_start:
                    continue
                input_idx = broll_inputs.get((i, bidx))
                if input_idx is None:
                    continue
                source_offset = max(0.0, run_start - item["start"])
                visible_duration = local_end - local_start
                broll_label = f"hbr{i}_{bidx}"
                graph.append(
                    f"[{input_idx}:v]trim=start={source_offset:.3f}:duration={visible_duration:.3f},"
                    f"setpts=PTS-STARTPTS+{local_start:.3f}/TB,"
                    f"scale={out_w}:{out_h}:force_original_aspect_ratio=increase:flags=lanczos,"
                    f"crop={out_w}:{out_h},setsar=1,format=yuv420p[{broll_label}]"
                )
                out_label = f"hmove{i}_{bidx}"
                graph.append(
                    f"[{source}][{broll_label}]overlay=0:0:eof_action=pass:format=auto:"
                    f"enable='between(t,{local_start:.3f},{local_end:.3f})'[{out_label}]"
                )
                source = out_label
            prog_label = f"hprog{i}"
            progress_h = 8 if str(montage_plan.get("tier") or "") == "paid" else 6
            graph.append(
                f"[{source}]drawbox=x=0:y=0:w='iw*min(1,(t+{run_start:.6f})/{max(duration, 0.01):.6f})':"
                f"h={progress_h}:color=0xF7C948:t=fill[pre{i}]"
            )
        graph.append(_relabel_caption_graph(run_cap, i))

    graph.append("".join(f"[burn{i}]" for i in range(len(runs))) + f"concat=n={len(runs)}:v=1:a=0[vout]")
    if clean_output:
        graph.append("".join(f"[clean{i}]" for i in range(len(runs))) + f"concat=n={len(runs)}:v=1:a=0[cleanout]")

    fps_arg = f"{out_fps:.3f}".rstrip("0").rstrip(".")
    audio_map = "0:a:0?"
    clean_audio_map = "0:a:0?"
    if montage_sfx:
        audio_labels = ["[voice]"]
        graph.append("[0:a:0]aresample=48000[voice]")
        for idx, item in enumerate(montage_sfx):
            delay_ms = max(0, int(round(item["start"] * 1000)))
            gain = 10 ** (item["gain_db"] / 20.0)
            label = f"hsfx{idx}"
            graph.append(f"[{sfx_input_start + idx}:a]volume={gain:.6f},adelay={delay_ms}|{delay_ms},aresample=48000[{label}]")
            audio_labels.append(f"[{label}]")
        graph.append("".join(audio_labels) + f"amix=inputs={len(audio_labels)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[hmix]")
        if clean_output:
            graph.append("[hmix]asplit=2[haout][haclean]")
            audio_map, clean_audio_map = "[haout]", "[haclean]"
        else:
            audio_map = "[hmix]"

    cmd = [
        "ffmpeg", "-y", "-nostdin", "-hide_banner",
        "-ss", f"{max(0.0, start):.6f}", "-t", f"{duration:.6f}", "-accurate_seek", "-i", video_path,
        *extra_inputs,
        "-filter_complex", ";".join(graph),
        "-frames:v", str(total_frames), "-map", "[vout]", "-map", audio_map, *_output_codec_args(fps_arg), output_path,
    ]
    if clean_output:
        cmd.extend([
            "-frames:v", str(total_frames), "-map", "[cleanout]", "-map", clean_audio_map, *_output_codec_args(fps_arg), clean_output,
        ])
    _run_ffmpeg(cmd, "hybrid-timeline")


def _montage_number(value: Any, fallback: float = 0.0) -> float:
    try:
        parsed = float(value)
        return parsed if np.isfinite(parsed) else fallback
    except (TypeError, ValueError):
        return fallback


def _montage_zoom_runs(
    duration: float,
    out_fps: float,
    zooms: list,
) -> list[tuple[int, int, float]]:
    """Turn a declarative edit plan into fixed-size crop runs.

    FFmpeg's crop filter cannot reliably change its dimensions at runtime in
    this renderer.  A short sequence of static crops gives us an ease-out
    slow zoom without `zoompan`, while `sendcmd` keeps each crop centred on
    the tracked face.
    """
    total = max(1, int(round(max(0.01, duration) * out_fps)))
    factors = [1.0] * total
    for event in zooms if isinstance(zooms, list) else []:
        if not isinstance(event, dict):
            continue
        start = int(max(0, min(total - 1, round(_montage_number(event.get("start")) * out_fps))))
        end = int(max(start + 1, min(total, round(_montage_number(event.get("end")) * out_fps))))
        target = max(1.0, min(1.20, _montage_number(event.get("factor"), 1.0)))
        if str(event.get("type") or "").lower() == "slow":
            span = max(1, end - start)
            for frame in range(start, end):
                # Quadratic ease-out: a perceptible start, then a soft settle.
                p = (frame - start + 1) / span
                factors[frame] = max(factors[frame], 1.0 + (target - 1.0) * (1.0 - (1.0 - p) ** 2))
        else:
            for frame in range(start, end):
                factors[frame] = max(factors[frame], target)

    runs: list[tuple[int, int, float]] = []
    run_start = 0
    current = factors[0]
    for frame in range(1, total + 1):
        changed = frame == total or abs(factors[frame] - current) > 0.012
        if changed:
            runs.append((run_start, frame, round(current, 4)))
            if frame < total:
                run_start = frame
                current = factors[frame]
    # Sub-frame source material can make 2-frame runs noisy and expensive.
    # Keep the scheduler's visual rhythm but merge a run shorter than 2 frames.
    merged: list[tuple[int, int, float]] = []
    for start, end, factor in runs:
        if merged and end - start < 2:
            prev_start, _prev_end, prev_factor = merged[-1]
            merged[-1] = (prev_start, end, prev_factor)
        else:
            merged.append((start, end, factor))
    return merged or [(0, total, 1.0)]


def _montage_broll_items(plan: dict, duration: float) -> list[dict]:
    items: list[dict] = []
    for raw in plan.get("broll", []) if isinstance(plan, dict) else []:
        if not isinstance(raw, dict):
            continue
        local_path = str(raw.get("local_path") or "")
        start = _montage_number(raw.get("start"), -1.0)
        end = _montage_number(raw.get("end"), -1.0)
        asset = raw.get("asset") if isinstance(raw.get("asset"), dict) else {}
        if (
            not local_path
            or not os.path.isfile(local_path)
            or str(asset.get("kind") or "") != "video"
            or start < 2.0
            or end <= start
        ):
            continue
        chapter_start = _montage_number(raw.get("chapter_start"), 0.0)
        chapter_end = _montage_number(raw.get("chapter_end"), duration)
        start = max(2.0, chapter_start, min(max(2.0, duration - 1.5), start))
        end = min(duration - 1.5, chapter_end, end, start + 4.0)
        if end - start < 2.0:
            continue
        items.append({
            "path": local_path,
            "kind": "video",
            "start": start,
            "end": end,
            "mode": "full",
        })
    return items


def _montage_sfx_items(plan: dict, duration: float) -> list[dict]:
    items: list[dict] = []
    last = -99.0
    for raw in plan.get("sfx", []) if isinstance(plan, dict) else []:
        if not isinstance(raw, dict):
            continue
        local_path = str(raw.get("local_path") or "")
        start = _montage_number(raw.get("start"), -1.0)
        if not local_path or not os.path.isfile(local_path) or not (0 <= start < duration) or start - last < 1.9:
            continue
        items.append({
            "path": local_path,
            "start": start,
            "gain_db": max(-18.0, min(-12.0, _montage_number(raw.get("gain_db"), -15.0))),
        })
        last = start
    return items


def _encode_montage_timeline(
    *,
    video_path: str,
    start: float,
    duration: float,
    output_path: str,
    clean_output: str | None,
    blocks: list,
    style: str,
    font_path: str,
    fonts_dir: str,
    out_w: int,
    out_h: int,
    out_fps: float,
    src_w: int,
    src_h: int,
    fps_src: float,
    cx_smooth: np.ndarray | None,
    cy_smooth: np.ndarray | None,
    zoom_smooth: np.ndarray | None,
    hook_text: str | None,
    hook_duration: float,
    hook_style: str,
    caption_dy: int,
    hook_dy: int,
    hook_offset_x: float,
    hook_scale: float,
    hook_box_width: float,
    plan: dict,
    tmp: str,
) -> None:
    """Compose face-anchored crop runs, full-screen video B-roll and captions."""
    import render_subtitles as rs

    default_zoom = float(rs.MONO_FACE_ZOOM)
    total_frames = max(1, int(round(duration * out_fps)))
    runs = _montage_zoom_runs(duration, out_fps, plan.get("zooms", []))
    broll = _montage_broll_items(plan, duration)
    sfx = _montage_sfx_items(plan, duration)
    broll_input_start = 1
    sfx_input_start = broll_input_start + len(broll)
    caption_input_start = sfx_input_start + len(sfx)
    caption_graph, caption_inputs, _caption_map, _unused_clean = _caption_stage(
        tmp,
        duration=duration,
        out_w=out_w,
        out_h=out_h,
        style=style,
        font_path=font_path,
        fonts_dir=fonts_dir,
        blocks=blocks,
        hook_text=hook_text,
        hook_duration=hook_duration,
        hook_style=hook_style,
        layout_mode="normal",
        want_clean=False,
        caption_dy=caption_dy,
        hook_dy=hook_dy,
        hook_scale=hook_scale,
        hook_offset_x=hook_offset_x,
        hook_box_width=hook_box_width,
        input_index_start=caption_input_start,
    )

    extra_inputs: list[str] = []
    for item in broll:
        # No stream loop: every B-roll starts at its own first frame.
        extra_inputs.extend(["-i", item["path"]])
    for item in sfx:
        extra_inputs.extend(["-i", item["path"]])
    extra_inputs.extend(caption_inputs)

    graph: list[str] = [
        f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.6f},trim=end_frame={total_frames},setpts=PTS-STARTPTS[base]",
        f"[base]split={len(runs)}" + "".join(f"[run{i}]" for i in range(len(runs))),
    ]
    for i, (start_frame, end_frame, factor) in enumerate(runs):
        run_duration = (end_frame - start_frame) / out_fps
        run_start = start_frame / out_fps
        crop_zoom = default_zoom * factor
        x0, y0, w0, h0 = track_crop_at_output_frame(
            src_w, src_h, out_w, out_h, cx_smooth, cy_smooth, zoom_smooth,
            crop_zoom, rs.MONO_EYE_Y_IN_FRAME,
            output_idx=start_frame, out_fps=out_fps, track_is_output=True, fps_src=fps_src,
        )
        cmd_path = os.path.join(tmp, f"montage-crop-{i}.txt")
        Path(cmd_path).write_text(
            build_sendcmd(
                run_duration, src_w, src_h, out_w, out_h, cx_smooth, cy_smooth,
                zoom_smooth, fps_src, crop_zoom, rs.MONO_EYE_Y_IN_FRAME,
                track_offset=run_start, lock_w=w0, lock_h=h0, out_fps=out_fps,
                track_is_output=True, clip_start=start,
            ),
            encoding="utf-8",
        )
        graph.append(
            f"[run{i}]trim=start_frame={start_frame}:end_frame={end_frame},setpts=PTS-STARTPTS,"
            f"sendcmd=f='{_filter_path(cmd_path)}',crop={w0}:{h0}:{x0}:{y0},"
            f"scale={out_w}:{out_h}:flags=lanczos,setsar=1,format=yuv420p[mrun{i}]"
        )
    graph.append("".join(f"[mrun{i}]" for i in range(len(runs))) + f"concat=n={len(runs)}:v=1:a=0[mjoined]")

    source = "mjoined"
    for idx, item in enumerate(broll):
        insert_duration = item["end"] - item["start"]
        graph.append(
            f"[{broll_input_start + idx}:v]trim=start=0:duration={insert_duration:.3f},"
            f"setpts=PTS-STARTPTS+{item['start']:.3f}/TB,"
            f"scale={out_w}:{out_h}:force_original_aspect_ratio=increase:flags=lanczos,"
            f"crop={out_w}:{out_h},setsar=1,format=yuv420p[br{idx}]"
        )
        out_label = f"moverlay{idx}"
        graph.append(
            f"[{source}][br{idx}]overlay=0:0:eof_action=pass:format=auto:"
            f"enable='between(t,{item['start']:.3f},{item['end']:.3f})'[{out_label}]"
        )
        source = out_label

    progress_h = 8 if str(plan.get("tier") or "") == "paid" else 6
    graph.append(
        f"[{source}]drawbox=x=0:y=0:w='iw*min(1,t/{max(duration, 0.01):.6f})':"
        f"h={progress_h}:color=0xF7C948:t=fill[mprogress]"
    )
    if clean_output:
        graph.append("[mprogress]split=2[pre][cleanout]")
    else:
        graph.append("[mprogress]null[pre]")
    graph.append(caption_graph)

    audio_map = "0:a:0?"
    clean_audio_map = "0:a:0?"
    if sfx:
        audio_labels = ["[voice]"]
        graph.append("[0:a:0]aresample=48000[voice]")
        for idx, item in enumerate(sfx):
            delay_ms = max(0, int(round(item["start"] * 1000)))
            gain = 10 ** (item["gain_db"] / 20.0)
            label = f"sfx{idx}"
            graph.append(
                f"[{sfx_input_start + idx}:a]volume={gain:.6f},adelay={delay_ms}|{delay_ms},aresample=48000[{label}]"
            )
            audio_labels.append(f"[{label}]")
        mixed = "".join(audio_labels) + f"amix=inputs={len(audio_labels)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[mix]"
        graph.append(mixed)
        if clean_output:
            graph.append("[mix]asplit=2[aout][aclean]")
            audio_map, clean_audio_map = "[aout]", "[aclean]"
        else:
            audio_map = "[mix]"

    fps_arg = f"{out_fps:.3f}".rstrip("0").rstrip(".")
    cmd = [
        "ffmpeg", "-y", "-nostdin", "-hide_banner",
        "-ss", f"{max(0.0, start):.6f}", "-t", f"{duration:.6f}", "-accurate_seek", "-i", video_path,
        *extra_inputs,
        "-filter_complex", ";".join(graph),
        "-frames:v", str(total_frames), "-map", "[vout]", "-map", audio_map, *_output_codec_args(fps_arg), output_path,
    ]
    if clean_output:
        cmd.extend([
            "-frames:v", str(total_frames), "-map", "[cleanout]", "-map", clean_audio_map,
            *_output_codec_args(fps_arg), clean_output,
        ])
    print(f"[MONTAGE] runs={len(runs)} broll={len(broll)} sfx={len(sfx)}", flush=True)
    _run_ffmpeg(cmd, "montage-timeline")


def render_talk_pass2(
    *,
    video_path: str,
    start: float,
    duration: float,
    output_path: str,
    blocks: list,
    style: str,
    font_path: str,
    out_w: int,
    out_h: int,
    out_fps: float,
    src_w: int,
    src_h: int,
    fps_src: float,
    cx_smooth: np.ndarray | None,
    cy_smooth: np.ndarray | None,
    zoom_smooth: np.ndarray | None,
    layout_split_mask: np.ndarray | None,
    split_lock_top: np.ndarray | None,
    split_lock_bot: np.ndarray | None,
    face_positions: list,
    hook_text: str | None,
    hook_duration: float,
    clean_output: str | None,
    work_dir: str | None = None,
    hook_style: str = "actuel",
    clip_format: str = "9:16",
    gated_layout: str = "split_vertical",
    caption_offset_y: float = 0.0,
    hook_offset_y: float = 0.0,
    hook_offset_x: float = 0.0,
    hook_scale: float = 1.0,
    hook_box_width: float = 0.0,
    montage_plan: dict | None = None,
    full_frame: bool = False,
) -> dict[str, Any]:
    import render_subtitles as rs

    t0 = time.monotonic()
    work = work_dir or str(Path(output_path).parent)
    os.makedirs(work, exist_ok=True)
    fonts_dir = str(Path(font_path).parent) if font_path else str(Path(__file__).parent / "fonts")
    cw, ch, pad_y = square_pillarbox(out_w, out_h, clip_format == "1:1")
    pre_tail = yuv_pre_tail(out_w, out_h, pad_y)
    caption_dy = offset_y_px(caption_offset_y, ch)
    hook_dy = offset_y_px(hook_offset_y, ch)

    total_frames = max(1, int(round(duration * out_fps)))
    frame_runs = extract_frame_runs(layout_split_mask, total_frames)
    if clip_format == "1:1":
        # Split unused: square content inside a 9:16 phone canvas.
        frame_runs = [(0, total_frames, False)]
    runs = [(a / out_fps, b / out_fps, split) for a, b, split in frame_runs]

    split_frames = sum(b - a for a, b, is_split in frame_runs if is_split)
    split_sec = split_frames / out_fps
    stacked_mode = "visio_split" if gated_layout == "visio_split" else "split_vertical"
    effective_mode = "full_frame" if full_frame and clip_format == "9:16" else (stacked_mode if split_frames else "normal")
    print(
        f"[CLIP-STEP] RENDER pass2 start mode={effective_mode} dur={float(duration):.1f}s runs={len(runs)}",
        flush=True,
    )

    with tempfile.TemporaryDirectory(prefix="ffburn-", dir=work) as tmp:
        default_zoom = float(rs.MONO_FACE_ZOOM)

        montage_enabled = (
            isinstance(montage_plan, dict)
            and montage_plan.get("enabled") is True
            and clip_format == "9:16"
            and effective_mode != "full_frame"
        )
        montage_mono = montage_enabled and (
            effective_mode not in ("split_vertical", "visio_split")
            or all(not v for _a, _b, v in runs)
        )
        if effective_mode == "full_frame":
            cap_f, extra, map_v, clean_map = _caption_stage(
                tmp, duration=duration, out_w=out_w, out_h=out_h, style=style,
                font_path=font_path, fonts_dir=fonts_dir, blocks=blocks,
                hook_text=hook_text, hook_duration=hook_duration, hook_style=hook_style,
                layout_mode="normal", want_clean=bool(clean_output),
                caption_dy=caption_dy, hook_dy=hook_dy, hook_scale=hook_scale,
                hook_offset_x=hook_offset_x, hook_box_width=hook_box_width,
            )
            vf = (
                f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.3f},"
                f"scale={out_w}:{out_h}:force_original_aspect_ratio=decrease:"
                f"force_divisible_by=2:flags=lanczos,"
                f"pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:black,"
                f"setsar=1,format=yuv420p[pre];{cap_f}"
            )
            _encode_filter(
                video_path, start, duration, output_path, vf, map_v,
                extra_inputs=extra, clean_output=clean_output, clean_map=clean_map,
                out_fps=out_fps, seek_mode="accurate",
            )
        elif montage_mono:
            _encode_montage_timeline(
                video_path=video_path,
                start=start,
                duration=duration,
                output_path=output_path,
                clean_output=clean_output,
                blocks=blocks,
                style=style,
                font_path=font_path,
                fonts_dir=fonts_dir,
                out_w=cw,
                out_h=ch,
                out_fps=out_fps,
                src_w=src_w,
                src_h=src_h,
                fps_src=fps_src,
                cx_smooth=cx_smooth,
                cy_smooth=cy_smooth,
                zoom_smooth=zoom_smooth,
                hook_text=hook_text,
                hook_duration=hook_duration,
                hook_style=hook_style,
                caption_dy=caption_dy,
                hook_dy=hook_dy,
                hook_offset_x=hook_offset_x,
                hook_scale=hook_scale,
                hook_box_width=hook_box_width,
                plan=montage_plan,
                tmp=tmp,
            )
        elif effective_mode not in ("split_vertical", "visio_split") or all(not v for _a, _b, v in runs):
            cap_f, extra, map_v, clean_map = _caption_stage(
                tmp,
                duration=duration,
                out_w=cw,
                out_h=ch,
                style=style,
                font_path=font_path,
                fonts_dir=fonts_dir,
                blocks=blocks,
                hook_text=hook_text,
                hook_duration=hook_duration,
                hook_style=hook_style,
                layout_mode="normal",
                want_clean=bool(clean_output),
                overlay_y=pad_y,
                caption_dy=caption_dy,
                hook_dy=hook_dy,
                hook_scale=hook_scale,
                hook_offset_x=hook_offset_x,
                hook_box_width=hook_box_width,
            )
            x0, y0, w0, h0 = track_crop_at_output_frame(
                src_w, src_h, cw, ch,
                cx_smooth, cy_smooth, zoom_smooth,
                default_zoom, rs.MONO_EYE_Y_IN_FRAME,
                out_fps=out_fps,
                track_is_output=True,
                fps_src=fps_src,
            )
            # #region agent log
            _sx = (cw / max(w0, 1))
            _sy = (ch / max(h0, 1))
            _agent_dbg(
                "A",
                "ffmpeg_burn.py:render_talk_pass2:mono",
                "mono crop vs output scale",
                {
                    "video": os.path.basename(video_path),
                    "src_w": src_w,
                    "src_h": src_h,
                    "out_w": cw,
                    "out_h": ch,
                    "zoom": default_zoom,
                    "crop_w": w0,
                    "crop_h": h0,
                    "scale_x": round(_sx, 3),
                    "scale_y": round(_sy, 3),
                    "crop_pixels": w0 * h0,
                    "native_9x16_w": int(src_h * 9 / 16),
                    "native_9x16_h": src_h,
                    "crf_env": os.environ.get("RENDER_LIBX264_CRF"),
                    "preset_env": os.environ.get("RENDER_LIBX264_PRESET"),
                },
            )
            # #endregion
            cmd_path = os.path.join(tmp, "crop.txt")
            Path(cmd_path).write_text(
                build_sendcmd(
                    duration, src_w, src_h, cw, ch,
                    cx_smooth, cy_smooth, zoom_smooth, fps_src,
                    default_zoom, rs.MONO_EYE_Y_IN_FRAME,
                    lock_w=w0, lock_h=h0,
                    out_fps=out_fps,
                    track_is_output=True,
                    clip_start=start,
                ),
                encoding="utf-8",
            )
            log_mono_crop_trace(
                clip_start=start,
                run_start_frame=0,
                run_end_frame=total_frames,
                src_w=src_w,
                src_h=src_h,
                out_w=cw,
                out_h=ch,
                out_fps=out_fps,
                fps_src=fps_src,
                cx=cx_smooth,
                cy=cy_smooth,
                zoom=zoom_smooth,
                default_zoom=default_zoom,
                eye_y=rs.MONO_EYE_Y_IN_FRAME,
                lock_w=w0,
                lock_h=h0,
            )
            vf_send = _talk_crop_vf(
                out_fps, w0, h0, x0, y0, cw, ch, pre_tail, cap_f, cmd_path
            )
            vf_static = _talk_crop_vf(
                out_fps, w0, h0, x0, y0, cw, ch, pre_tail, cap_f, None
            )
            _encode_sendcmd_or_static(
                video_path, start, duration, output_path,
                vf_send, vf_static, map_v,
                extra_inputs=extra,
                clean_output=clean_output, clean_map=clean_map,
                out_fps=out_fps,
                seek_mode="accurate",
            )
        else:
            _encode_hybrid_timeline(
                video_path=video_path,
                start=start,
                duration=duration,
                total_frames=total_frames,
                runs=frame_runs,
                output_path=output_path,
                clean_output=clean_output,
                blocks=blocks,
                style=style,
                font_path=font_path,
                fonts_dir=fonts_dir,
                out_w=out_w,
                out_h=out_h,
                out_fps=out_fps,
                src_w=src_w,
                src_h=src_h,
                fps_src=fps_src,
                cx_smooth=cx_smooth,
                cy_smooth=cy_smooth,
                zoom_smooth=zoom_smooth,
                split_lock_top=split_lock_top,
                split_lock_bot=split_lock_bot,
                face_positions=face_positions,
                hook_text=hook_text,
                hook_duration=hook_duration,
                hook_style=hook_style,
                gated_layout=gated_layout,
                caption_dy=caption_dy,
                hook_dy=hook_dy,
                hook_offset_x=hook_offset_x,
                hook_scale=hook_scale,
                hook_box_width=hook_box_width,
                tmp=tmp,
                montage_plan=montage_plan if montage_enabled else None,
            )
            # The former per-run MP4/copy-concat path is deliberately kept
            # below only as an emergency rollback reference. This return makes
            # hybrid clips strictly single-command/single-encoder in production.
            elapsed = time.monotonic() - t0
            print(f"[CLIP-STEP] RENDER pass2 ok {elapsed:.1f}s mode={effective_mode}", flush=True)
            print(f"[TIMING] pass2 (ffmpeg-native) {elapsed:.1f}s engine=ffmpeg mode={effective_mode}", flush=True)
            return {
                "effective_mode": effective_mode,
                "split_frames": split_frames,
                "total_frames": total_frames,
                "split_ratio": split_frames / total_frames,
                "montage_applied": montage_enabled,
            }
            parts: list[str] = []
            clean_parts: list[str] = []
            for i, (a, b, is_split) in enumerate(runs):
                part = os.path.join(tmp, f"run-{i}.mp4")
                clean_part = (
                    os.path.join(tmp, f"run-{i}-clean.mp4") if clean_output else None
                )
                dur = max(0.08, b - a)
                abs_start = start + a
                cap_dir = os.path.join(tmp, f"cap-{i}")
                os.makedirs(cap_dir, exist_ok=True)
                run_blocks = shift_blocks(blocks, a, dur)
                run_layout = caption_layout_for_run(is_split, gated_layout)
                print(
                    f"[CAPTIONS] run={i} is_split={int(is_split)} layout_mode={run_layout} dur={dur:.2f}s",
                    flush=True,
                )
                run_cap, run_extra, run_map, run_clean_map = _caption_stage(
                    cap_dir,
                    duration=dur,
                    out_w=out_w,
                    out_h=out_h,
                    style=style,
                    font_path=font_path,
                    fonts_dir=fonts_dir,
                    blocks=run_blocks,
                    hook_text=hook_text if i == 0 else None,
                    hook_duration=hook_duration,
                    hook_style=hook_style,
                    layout_mode=run_layout,
                    want_clean=bool(clean_output),
                    caption_dy=caption_dy,
                    hook_dy=hook_dy if i == 0 else 0,
                    hook_scale=hook_scale,
                    hook_offset_x=hook_offset_x,
                    hook_box_width=hook_box_width,
                )
                if is_split:
                    (tx, ty), (bx, by) = _split_lock_at(
                        split_lock_top, split_lock_bot, (a + b) / 2.0, out_fps, face_positions
                    )
                    if gated_layout == "visio_split":
                        left, right = (tx, ty), (bx, by)
                        if left[0] > right[0]:
                            left, right = right, left
                        top_h, bot_h = rs.visio_panel_heights(out_h, 0)
                        x1, y1, w1, h1 = rs.visio_tile_crop_rect(
                            src_w, src_h, out_w, top_h, left[0], left[1], "left"
                        )
                        x2, y2, w2, h2 = rs.visio_tile_crop_rect(
                            src_w, src_h, out_w, bot_h, right[0], right[1], "right"
                        )
                        x1, y1, w1, h1 = even_int(x1), even_int(y1), even_int(w1), even_int(h1)
                        x2, y2, w2, h2 = even_int(x2), even_int(y2), even_int(w2), even_int(h2)
                        seam_x = even_int(src_w * rs.VISIO_SEAM_X)
                        if x1 + w1 > seam_x:
                            w1 = even_int(max(2, seam_x - x1))
                        if x2 < seam_x:
                            w2 = even_int(max(2, x2 + w2 - seam_x))
                            x2 = seam_x
                        # #region agent log
                        rs._dbg79(
                            "E",
                            "ffmpeg_burn.py:render_talk_pass2:visio",
                            "ffmpeg visio crops after even/seam clamp",
                            {
                                "src": [src_w, src_h],
                                "faces": {"left": list(left), "right": list(right)},
                                "top": [x1, y1, w1, h1, top_h],
                                "bot": [x2, y2, w2, h2, bot_h],
                                "seam_x": seam_x,
                                "left_cross": x1 + w1 > seam_x,
                                "right_cross": x2 < seam_x,
                                "zero_w": w1 < 2 or w2 < 2,
                            },
                        )
                        # #endregion
                    else:
                        scale = out_h / 1920.0 if out_h else 1.0
                        top_h = even_int(rs.SPLIT_TOP_H * scale)
                        bot_h = even_int(out_h - top_h)
                        zt = float(rs.split_shared_zoom(tx, bx))
                        x1, y1, w1, h1 = mono_crop_rect(src_w, src_h, out_w, top_h, tx, ty, zt, 0.36)
                        x2, y2, w2, h2 = mono_crop_rect(src_w, src_h, out_w, bot_h, bx, by, zt, 0.40)
                    # #region agent log
                    _agent_dbg(
                        "A",
                        "ffmpeg_burn.py:render_talk_pass2:split",
                        "split crop vs output scale",
                        {
                            "video": os.path.basename(video_path),
                            "src_w": src_w,
                            "src_h": src_h,
                            "gated_layout": gated_layout,
                            "top": {"w": w1, "h": h1, "out_h": top_h, "x": x1},
                            "bot": {"w": w2, "h": h2, "out_h": bot_h, "x": x2},
                        },
                    )
                    # #region agent log
                    try:
                        import render_subtitles as _rs_dbg

                        _rs_dbg._dbg79(
                            "C",
                            "ffmpeg_burn.py:render_talk_pass2:split",
                            "which stacked crop path",
                            {
                                "gated_layout": gated_layout,
                                "used_visio_tiles": gated_layout == "visio_split",
                                "top_x": x1,
                                "bot_x": x2,
                                "top_w": w1,
                                "bot_w": w2,
                            },
                        )
                    except Exception:
                        pass
                    # #endregion
                    # #endregion
                    vf = (
                        f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.3f},split=2[a][b];"
                        f"[a]crop={w1}:{h1}:{x1}:{y1},scale={out_w}:{top_h}:flags=lanczos[top];"
                        f"[b]crop={w2}:{h2}:{x2}:{y2},scale={out_w}:{bot_h}:flags=lanczos[bot];"
                        f"[top][bot]vstack=inputs=2,format=yuv420p[pre];{run_cap}"
                    )
                else:
                    x0, y0, w0, h0 = track_crop_at_output_frame(
                        src_w, src_h, out_w, out_h,
                        cx_smooth, cy_smooth, zoom_smooth,
                        default_zoom, rs.MONO_EYE_Y_IN_FRAME,
                        track_offset=a,
                        out_fps=out_fps,
                        track_is_output=True,
                        fps_src=fps_src,
                    )
                    cmd_path = os.path.join(tmp, f"crop-{i}.txt")
                    Path(cmd_path).write_text(
                        build_sendcmd(
                            dur, src_w, src_h, out_w, out_h,
                            cx_smooth, cy_smooth, zoom_smooth, fps_src,
                            default_zoom, rs.MONO_EYE_Y_IN_FRAME,
                            track_offset=a,
                            lock_w=w0, lock_h=h0,
                            out_fps=out_fps,
                            track_is_output=True,
                            clip_start=start,
                        ),
                        encoding="utf-8",
                    )
                    run_pre = "format=yuv420p[pre]"
                    vf = _talk_crop_vf(
                        out_fps, w0, h0, x0, y0, out_w, out_h, run_pre, run_cap, cmd_path
                    )
                    vf_static = _talk_crop_vf(
                        out_fps, w0, h0, x0, y0, out_w, out_h, run_pre, run_cap, None
                    )
                    _encode_sendcmd_or_static(
                        video_path, abs_start, dur, part, vf, vf_static, run_map,
                        extra_inputs=run_extra, out_fps=out_fps,
                        clean_output=clean_part, clean_map=run_clean_map,
                        seek_mode="accurate",
                    )
                    parts.append(part)
                    if clean_part and os.path.isfile(clean_part):
                        clean_parts.append(clean_part)
                    continue
                _encode_filter(
                    video_path, abs_start, dur, part, vf, run_map,
                    extra_inputs=run_extra, out_fps=out_fps,
                    clean_output=clean_part, clean_map=run_clean_map,
                    seek_mode="accurate",
                )
                parts.append(part)
                if clean_part and os.path.isfile(clean_part):
                    clean_parts.append(clean_part)
            raise AssertionError("obsolete per-run hybrid renderer reached")
            if clean_output:
                print(
                    f"[CLEAN] split clean skipped ({len(clean_parts)}/{len(parts)} parts) "
                    f"— not copying burned output",
                    flush=True,
                )
            # #region agent log
            try:
                import json as _json
                with open(
                    "/Users/macbookmae/Projets_Perso/vyrll/.cursor/debug-79afaa.log",
                    "a",
                    encoding="utf-8",
                ) as _f:
                    _f.write(
                        _json.dumps(
                            {
                                "sessionId": "79afaa",
                                "runId": "post-fix",
                                "hypothesisId": "E",
                                "location": "ffmpeg_burn.py:render_talk_pass2:split",
                                "message": "split clean vs burned",
                                "data": {
                                    "n_parts": len(parts),
                                    "n_clean_parts": len(clean_parts),
                                    "clean_written": bool(
                                        clean_output and os.path.isfile(clean_output)
                                    ),
                                    "same_path": bool(
                                        clean_output
                                        and os.path.abspath(clean_output)
                                        == os.path.abspath(output_path)
                                    ),
                                    "copied_burned": False,
                                },
                                "timestamp": int(time.time() * 1000),
                            }
                        )
                        + "\n"
                    )
            except Exception:
                pass
            # #endregion

    elapsed = time.monotonic() - t0
    print(
        f"[CLIP-STEP] RENDER pass2 ok {elapsed:.1f}s mode={effective_mode}",
        flush=True,
    )
    print(
        f"[TIMING] pass2 (ffmpeg-native) {elapsed:.1f}s engine=ffmpeg mode={effective_mode}",
        flush=True,
    )
    total_frames = max(1, int(round(duration * out_fps)))
    split_frames = int(round(split_sec * out_fps)) if effective_mode in ("split_vertical", "visio_split") else 0
    return {
        "effective_mode": effective_mode,
        "split_frames": split_frames,
        "total_frames": total_frames,
        "split_ratio": split_frames / total_frames,
        "montage_applied": montage_enabled,
    }


def _facecam_crop_rect(
    facecam: dict | None,
    src_w: int,
    src_h: int,
    panel_w: int,
    panel_h: int,
) -> tuple[int, int, int, int]:
    import stream_layout as sl

    if not facecam:
        return sl._cover_crop_rect(src_w, src_h, panel_w, panel_h, 0.5, 0.34)
    pip = sl._pip_pixel_box(facecam, src_w, src_h)
    fx, fy, fw, fh = pip
    face_cx = facecam.get("face_cx")
    face_cy = facecam.get("face_cy")
    if face_cx is None or face_cy is None:
        return fx, fy, even_int(fw), even_int(fh)
    ar = panel_w / float(panel_h)
    face_px = float(np.clip(float(face_cx) * src_w, fx + 4, fx + fw - 4))
    face_py = float(np.clip(float(face_cy) * src_h, fy + 4, fy + fh - 4))
    ch = min(fh, max(32, int(round(fh / max(1.0, float(sl.FACE_TOP_ZOOM))))))
    cw = max(32, int(round(ch * ar)))
    if cw > fw:
        cw = fw
        ch = max(32, min(fh, int(round(cw / ar))))
    cw, ch = even_int(cw), even_int(ch)
    x0 = int(np.clip(face_px - cw / 2.0, fx, fx + fw - cw))
    y0 = int(np.clip(face_py - sl.FACE_ANCHOR_Y * ch, fy, fy + fh - ch))
    x0 -= x0 % 2
    y0 -= y0 % 2
    return x0, y0, min(cw, fw), min(ch, fh)


def render_stream_pass2(
    *,
    video_path: str,
    start: float,
    duration: float,
    output_path: str,
    blocks: list,
    style: str,
    font_path: str,
    out_w: int,
    out_h: int,
    out_fps: float,
    src_w: int,
    src_h: int,
    layout: str,
    facecam: dict | None,
    mono_face: dict | None,
    game_rect: tuple[int, int, int, int] | None,
    hook_text: str | None,
    hook_duration: float,
    clean_output: str | None,
    work_dir: str | None = None,
    hook_style: str = "actuel",
    caption_offset_y: float = 0.0,
    hook_offset_y: float = 0.0,
    hook_offset_x: float = 0.0,
    hook_scale: float = 1.0,
    hook_box_width: float = 0.0,
) -> dict[str, Any]:
    import stream_layout as sl

    t0 = time.monotonic()
    print(
        f"[CLIP-STEP] RENDER stream start dur={float(duration):.1f}s layout={layout}",
        flush=True,
    )
    work = work_dir or str(Path(output_path).parent)
    fonts_dir = str(Path(font_path).parent) if font_path else str(Path(__file__).parent / "fonts")
    top_h = even_int(sl.STREAM_TOP_H * (out_h / float(sl.OUT_H)))
    bottom_h = even_int(out_h - top_h)

    with tempfile.TemporaryDirectory(prefix="ffstream-", dir=work) as tmp:
        layout_mode = "stream_stack" if layout == "stack" and facecam is not None else "normal"
        cap_f, extra, map_v, clean_map = _caption_stage(
            tmp,
            duration=duration,
            out_w=out_w,
            out_h=out_h,
            style=style,
            font_path=font_path,
            fonts_dir=fonts_dir,
            blocks=blocks,
            hook_text=hook_text,
            hook_duration=hook_duration,
            hook_style=hook_style,
            layout_mode=layout_mode,
            want_clean=bool(clean_output),
            caption_dy=offset_y_px(caption_offset_y, out_h),
            hook_dy=offset_y_px(hook_offset_y, out_h),
            hook_scale=hook_scale,
            hook_offset_x=hook_offset_x,
            hook_box_width=hook_box_width,
        )
        if layout == "mono" and mono_face is not None:
            cx = float(mono_face.get("face_cx", 0.5))
            cy = float(mono_face.get("face_cy", 0.45))
            x, y, w, h = mono_crop_rect(src_w, src_h, out_w, out_h, cx, cy, 1.12, 0.34)
            base = (
                f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.3f},"
                f"crop={w}:{h}:{x}:{y},scale={out_w}:{out_h}:flags=lanczos,format=yuv420p[pre]"
            )
        elif facecam is not None:
            cx0, cy0, cw, ch = _facecam_crop_rect(facecam, src_w, src_h, out_w, top_h)
            if game_rect is None:
                gx, gy, gw, gh = sl.gameplay_crop_rect(src_w, src_h, facecam, out_w, bottom_h)
            else:
                gx, gy, gw, gh = game_rect
            gx, gy, gw, gh = even_int(gx), even_int(gy), even_int(gw), even_int(gh)
            base = (
                f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.3f},split=2[cam][game];"
                f"[cam]crop={cw}:{ch}:{cx0}:{cy0},scale={out_w}:{top_h}:flags=lanczos[top];"
                f"[game]crop={gw}:{gh}:{gx}:{gy},scale={out_w}:{bottom_h}:flags=lanczos[bot];"
                f"[top][bot]vstack=inputs=2,format=yuv420p[pre]"
            )
        else:
            x, y, w, h = sl._cover_crop_rect(src_w, src_h, out_w, out_h, 0.5, 0.45)
            x, y, w, h = even_int(x), even_int(y), even_int(w), even_int(h)
            base = (
                f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.3f},"
                f"crop={w}:{h}:{x}:{y},scale={out_w}:{out_h}:flags=lanczos,format=yuv420p[pre]"
            )
        _encode_filter(
            video_path, start, duration, output_path, f"{base};{cap_f}", map_v,
            extra_inputs=extra,
            clean_output=clean_output, clean_map=clean_map,
            out_fps=out_fps,
        )

    elapsed = time.monotonic() - t0
    print(f"[CLIP-STEP] RENDER stream ok {elapsed:.1f}s", flush=True)
    print(f"[TIMING] stream render {elapsed:.1f}s engine=ffmpeg", flush=True)
    print(
        "[LAYOUT] effective_mode=stream_stack split_frames=0/1 ratio=0.000 gated_split=0",
        flush=True,
    )
    return {"effective_mode": "stream_stack", "split_frames": 0, "total_frames": 1, "split_ratio": 0.0}


def render_reburn_pass2(
    *,
    video_path: str,
    duration: float,
    output_path: str,
    blocks: list,
    style: str,
    font_path: str,
    out_w: int,
    out_h: int,
    out_fps: float,
    hook_text: str | None,
    hook_duration: float,
    hook_style: str = "actuel",
    clip_format: str = "9:16",
    caption_offset_y: float = 0.0,
    hook_offset_y: float = 0.0,
    hook_offset_x: float = 0.0,
    hook_scale: float = 1.0,
    hook_box_width: float = 0.0,
    caption_offset_x: float = 0.0,
    caption_scale: float = 1.0,
    caption_box_width: float = 0.0,
) -> None:
    t0 = time.monotonic()
    work = str(Path(output_path).parent)
    fonts_dir = str(Path(font_path).parent) if font_path else str(Path(__file__).parent / "fonts")
    cw, ch, pad_y = square_pillarbox(out_w, out_h, clip_format == "1:1")
    with tempfile.TemporaryDirectory(prefix="ffreburn-", dir=work) as tmp:
        cap_f, extra, map_v, _cm = _caption_stage(
            tmp,
            duration=duration,
            out_w=cw,
            out_h=ch,
            style=style,
            font_path=font_path,
            fonts_dir=fonts_dir,
            blocks=blocks,
            hook_text=hook_text,
            hook_duration=hook_duration,
            hook_style=hook_style,
            layout_mode="normal",
            want_clean=False,
            overlay_y=pad_y,
            caption_dy=offset_y_px(caption_offset_y, ch),
            hook_dy=offset_y_px(hook_offset_y, ch),
            hook_scale=hook_scale,
            hook_offset_x=hook_offset_x,
            hook_box_width=hook_box_width,
            caption_scale=caption_scale,
            caption_box_width=caption_box_width,
            caption_dx=offset_y_px(caption_offset_x, cw),
        )
        if clip_format == "1:1":
            vf = (
                f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.3f},"
                f"scale={out_w}:{out_h}:force_original_aspect_ratio=decrease:flags=lanczos,"
                f"pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p[pre];{cap_f}"
            )
        else:
            vf = (
                f"[0:v]setpts=PTS-STARTPTS,fps={out_fps:.3f},"
                f"scale={out_w}:{out_h}:force_original_aspect_ratio=increase:flags=lanczos,"
                f"crop={out_w}:{out_h},format=yuv420p[pre];{cap_f}"
            )
        _encode_filter(
            video_path, 0.0, duration, output_path, vf, map_v,
            extra_inputs=extra, out_fps=out_fps,
        )
    print(f"[BASE-VIDEO] DONE in {time.monotonic() - t0:.1f}s engine=ffmpeg", flush=True)
