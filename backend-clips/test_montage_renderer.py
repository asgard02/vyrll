import os
import tempfile
import unittest

import ffmpeg_burn


class MontageRendererPolicyTests(unittest.TestCase):
    def test_broll_is_video_only_full_screen_and_chapter_bounded(self):
        with tempfile.NamedTemporaryFile(suffix=".mp4") as video:
            plan = {
                "broll": [
                    {
                        "local_path": video.name,
                        "asset": {"kind": "video"},
                        "chapter_start": 3,
                        "chapter_end": 7,
                        "start": 4,
                        "end": 9,
                        "mode": "card",
                    }
                ]
            }
            items = ffmpeg_burn._montage_broll_items(plan, 12)
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0]["mode"], "full")
            self.assertEqual(items[0]["start"], 4)
            self.assertEqual(items[0]["end"], 7)

    def test_image_and_short_insert_are_rejected(self):
        with tempfile.NamedTemporaryFile(suffix=".jpg") as image:
            plan = {
                "broll": [
                    {
                        "local_path": image.name,
                        "asset": {"kind": "image"},
                        "chapter_start": 2,
                        "chapter_end": 6,
                        "start": 3,
                        "end": 5,
                    },
                    {
                        "local_path": image.name,
                        "asset": {"kind": "video"},
                        "chapter_start": 2,
                        "chapter_end": 6,
                        "start": 3,
                        "end": 4.5,
                    },
                ]
            }
            self.assertEqual(ffmpeg_burn._montage_broll_items(plan, 10), [])


if __name__ == "__main__":
    unittest.main()
