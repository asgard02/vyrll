import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest


class TestCameraRendererTrace(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory(prefix="camera-trace-")
        tmp = cls._tmp.name
        cls.source = os.path.join(tmp, "source.mp4")
        cls.proxy = os.path.join(tmp, "proxy.mp4")
        cls.output = os.path.join(tmp, "output.mp4")
        transcription = os.path.join(tmp, "transcription.json")
        positions = os.path.join(tmp, "faces.json")

        made = subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=640x360:rate=24:duration=0.75",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=0.75",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-preset",
                "ultrafast",
                "-c:a",
                "aac",
                "-shortest",
                cls.source,
            ],
            capture_output=True,
        )
        if made.returncode != 0:
            raise unittest.SkipTest("ffmpeg cannot create the camera trace fixture")
        shutil.copyfile(cls.source, cls.proxy)
        with open(transcription, "w", encoding="utf-8") as handle:
            json.dump({"segments": []}, handle)
        with open(positions, "w", encoding="utf-8") as handle:
            json.dump(
                [
                    {"cx": 0.27, "cy": 0.34, "area": 0.025, "has_eyes": True},
                    {"cx": 0.73, "cy": 0.34, "area": 0.024, "has_eyes": True},
                ],
                handle,
            )

        script = os.path.join(os.path.dirname(__file__), "render_subtitles.py")
        env = {
            **os.environ,
            "RENDER_ENGINE": "ffmpeg",
            "CAMERA_DISABLE_MEDIAPIPE": "1",
            "MPLCONFIGDIR": tmp,
            "XDG_CACHE_HOME": tmp,
        }
        cls.proc = subprocess.run(
            [
                sys.executable,
                script,
                cls.source,
                "0",
                "0.5",
                cls.output,
                transcription,
                "--format",
                "9:16",
                "--smart-crop",
                "--proxy-path",
                cls.proxy,
                "--split-vertical",
                "--face-positions",
                positions,
                "--out-width",
                "180",
                "--out-height",
                "320",
            ],
            cwd=os.path.dirname(__file__),
            env=env,
            capture_output=True,
            text=True,
            timeout=120,
        )
        cls.log = f"{cls.proc.stdout}\n{cls.proc.stderr}"

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def test_proxy_smart_crop_split_reaches_pipeline_selected(self):
        self.assertNotIn("UnboundLocalError", self.log)
        self.assertIn('"stage":"pipeline_selected"', self.log)
        self.assertIn('"proxy_available":true', self.log)

    def test_short_render_emits_all_camera_summaries(self):
        self.assertEqual(self.proc.returncode, 0, self.log[-8000:])
        self.assertTrue(os.path.isfile(self.output))
        for stage in (
            "pipeline_selected",
            "split_candidate_summary",
            "split_preflight_summary",
            "timeline_to_renderer",
            "render_complete",
        ):
            self.assertIn(f'"stage":"{stage}"', self.log)
        self.assertIn('"requested_mode":"split_vertical"', self.log)
        self.assertRegex(self.log, r'"rendered_mode":"(?:normal|split_vertical)"')
        self.assertRegex(self.log, r'"mono_frames":\d+')
        self.assertRegex(self.log, r'"split_frames":\d+')


if __name__ == "__main__":
    unittest.main()
