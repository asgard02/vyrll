import unittest
from types import SimpleNamespace
from unittest.mock import patch
import numpy as np
import render_subtitles as rs
from full_frame_detection import distinct_full_frame_faces, summarize_stable_faces


class FullFrameDetectionTests(unittest.TestCase):
    def setUp(self):
        self.faces = [(0.15, 0.3), (0.5, 0.3), (0.85, 0.3)]

    def test_three_stable_faces_across_three_samples(self):
        samples = [self.faces, [(x + 0.02, y) for x, y in self.faces], self.faces[::-1]]
        result = summarize_stable_faces(samples)
        self.assertTrue(result["stable"])
        self.assertEqual(result["reason"], "stable_three_faces")
        self.assertEqual(result["face_counts"], [3, 3, 3])
        self.assertEqual(result["longest_stable_run"], 3)

    def test_stacked_video_call_faces_are_not_merged_by_x_alone(self):
        faces = [(0.25, 0.2, 0.05, True), (0.25, 0.7, 0.05, True),
                 (0.75, 0.2, 0.05, True), (0.75, 0.7, 0.05, True),
                 (0.26, 0.21, 0.04, True)]
        distinct = distinct_full_frame_faces(faces)
        self.assertEqual(len(distinct), 4)
        self.assertTrue(summarize_stable_faces([distinct] * 3)["stable"])

    def test_detection_keeps_true_vertical_position_for_lower_tiles(self):
        box = SimpleNamespace(origin_x=20, origin_y=70, width=20, height=10)
        detection = SimpleNamespace(bounding_box=box, keypoints=[])
        detector = SimpleNamespace(detect=lambda _image: SimpleNamespace(detections=[detection]))
        media = SimpleNamespace(Image=lambda **kwargs: kwargs, ImageFormat=SimpleNamespace(SRGB=0))
        boxes = []
        with patch.object(rs, "_get_mp_face_detector", return_value=detector), \
             patch.object(rs, "mp", media), \
             patch.object(rs, "_eye_anchor_from_keypoints", return_value=(0.3, 0.48, True)):
            faces = rs._detect_faces_mp_raw(np.zeros((100, 100, 3), dtype=np.uint8), box_candidates=boxes)
        self.assertEqual(faces[0][1], 0.48)
        self.assertEqual(boxes[0][1], 0.75)

    def test_two_faces_do_not_trigger(self):
        result = summarize_stable_faces([self.faces[:2]] * 5)
        self.assertFalse(result["stable"])
        self.assertEqual(result["reason"], "fewer_than_three_faces")

    def test_dynamic_multi_person_shots_do_not_trigger(self):
        samples = [self.faces, [(0.05, 0.75), (0.4, 0.75), (0.75, 0.75)], self.faces]
        self.assertEqual(summarize_stable_faces(samples)["reason"], "positions_unstable")

    def test_missing_sample_breaks_consecutive_sequence(self):
        result = summarize_stable_faces([self.faces, self.faces, [], self.faces, self.faces])
        self.assertFalse(result["stable"])
        self.assertEqual(result["longest_stable_run"], 2)

    def test_too_few_samples_do_not_trigger(self):
        self.assertEqual(summarize_stable_faces([self.faces, self.faces])["reason"], "insufficient_samples")


if __name__ == "__main__":
    unittest.main()
