import tempfile
import unittest
from unittest.mock import patch
import ffmpeg_burn as fb


class FullFrameRenderTests(unittest.TestCase):
    def test_vertical_canvas_preserves_source_and_audio_for_each_plan(self):
        for width, height in [(720, 1280), (1080, 1920)]:
            with self.subTest(width=width), tempfile.TemporaryDirectory() as work:
                with patch.object(fb, "_caption_stage", return_value=("[pre]null[vout]", [], "[vout]", "[clean]")) as caption, \
                     patch.object(fb, "_encode_filter") as encode:
                    result = fb.render_talk_pass2(
                        video_path="source.mp4", start=1, duration=3, output_path="result.mp4",
                        blocks=[{"text": "test"}], style="impact", font_path="font.ttf",
                        out_w=width, out_h=height, out_fps=24, src_w=1280, src_h=720,
                        fps_src=30, cx_smooth=None, cy_smooth=None, zoom_smooth=None,
                        layout_split_mask=None, split_lock_top=None, split_lock_bot=None,
                        face_positions=[], hook_text="Titre", hook_duration=3,
                        clean_output="clean.mp4", work_dir=work, full_frame=True,
                    )
                self.assertEqual(result["effective_mode"], "full_frame")
                self.assertEqual(caption.call_args.kwargs["hook_text"], "Titre")
                self.assertEqual(caption.call_args.kwargs["blocks"], [{"text": "test"}])
                self.assertTrue(caption.call_args.kwargs["want_clean"])
                graph = encode.call_args.args[4]
                self.assertIn(f"scale={width}:{height}:force_original_aspect_ratio=decrease", graph)
                self.assertIn(f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black", graph)
                self.assertNotIn("crop=", graph)
                self.assertEqual(encode.call_args.kwargs["clean_output"], "clean.mp4")
                cmd = fb.build_ffmpeg_encode_cmd(
                    "source.mp4", 1, 3, "result.mp4", graph, "[vout]",
                    clean_output="clean.mp4", clean_map="[clean]", out_fps=24,
                )
                self.assertEqual(cmd.count("0:a:0?"), 2)


    def test_subtitle_reburn_keeps_formatted_clean_base(self):
        with tempfile.TemporaryDirectory() as work:
            with patch.object(fb, "_caption_stage", return_value=("[pre]null[vout]", [], "[vout]", None)) as caption, \
                 patch.object(fb, "_encode_filter") as encode:
                fb.render_reburn_pass2(
                    video_path="already-letterboxed.mp4", duration=3,
                    output_path=work + "/result.mp4", blocks=[{"text": "modifié"}],
                    style="impact", font_path="font.ttf", out_w=1080, out_h=1920,
                    out_fps=24, hook_text="Titre", hook_duration=3, clip_format="9:16",
                )
            self.assertEqual(caption.call_args.kwargs["blocks"], [{"text": "modifié"}])
            self.assertEqual(encode.call_args.args[0], "already-letterboxed.mp4")
            graph = encode.call_args.args[4]
            self.assertIn("scale=1080:1920", graph)
            self.assertIn("crop=1080:1920", graph)


if __name__ == "__main__":
    unittest.main()
