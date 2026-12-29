"""Small offline regression set. Pass --player to exercise the compiled art."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from PIL import Image

from review import ROOT, BOX, W, H, POINTS, audit, connected, cycle_audit, edited, export, frames, track_regions

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--player', type=Path)
parser.add_argument('--report', type=Path)
args = parser.parse_args() if __name__ == '__main__' else parser.parse_args([])


class Review(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rgb = np.array(Image.open(ROOT/'demo.png').convert('RGB'))
        cls.mask = connected(cls.rgb, BOX, POINTS, 60)

    def test_components(self):
        one = connected(self.rgb, BOX, POINTS[:1], 60)
        self.assertLess(one.sum(), self.mask.sum())
        self.assertEqual(self.mask.sum(), 1217)
        self.assertFalse(self.mask[93,1470])
        self.assertTrue(np.array_equal(connected(self.rgb, BOX, POINTS[:1], 60, self.mask), self.mask))
        with self.assertRaisesRegex(ValueError,'outside box'):
            connected(self.rgb, BOX, [(0,0)], 60)
        with self.assertRaisesRegex(ValueError,'invalid box'):
            connected(self.rgb, [-1,0,10,10], [(1,1)], 60)

    def test_tracked_regions(self):
        labels, regions = track_regions(self.mask)
        self.assertEqual(len(regions), 4)
        self.assertEqual([r['id'] for r in regions], [1, 2, 3, 4])
        self.assertEqual(sum(r['pixels'] for r in regions), int(self.mask.sum()))
        observed = np.zeros_like(self.mask)
        observed[labels == 2] = True
        _, tracked = track_regions(self.mask, observed)
        self.assertEqual(tracked[1]['observed_pixels'], tracked[1]['pixels'])
        self.assertEqual(tracked[1]['mask_coverage'], 1.0)
        self.assertEqual(tracked[0]['observed_pixels'], 0)

    def test_connected_boundary_can_merge_when_tolerance_includes_divider(self):
        rgb = np.zeros((H, W, 3), dtype=np.uint8)
        rgb[20:30, 1420:1430] = 100
        rgb[20:30, 1430:1432] = 50  # divider is within tolerance of either pane
        rgb[20:30, 1432:1442] = 100
        separated = connected(rgb, (1400, 0, 1460, 40), [(1425, 25), (1436, 25)], 40)
        leaked = connected(rgb, (1400, 0, 1460, 40), [(1425, 25)], 50)
        self.assertEqual(len(track_regions(separated)[1]), 2)
        self.assertTrue(leaked[25, 1436])
        self.assertEqual(len(track_regions(leaked)[1]), 1)

    def test_proposal_does_not_absorb_large_matching_region(self):
        rgb = np.zeros((H, W, 3), dtype=np.uint8)
        rgb[20:40, 1420:1440] = 100
        rgb[20:30, 1460:1470] = 100  # small disconnected pane island
        rgb[80:280, 1500:1690] = 100  # large disconnected sky-like region
        proposal = np.zeros((H, W), dtype=bool)
        proposal[20:40, 1420:1440] = True
        proposal[20:30, 1460:1470] = True
        proposal[80:280, 1500:1615] = True  # majority of large region
        mask = connected(rgb, (1400, 0, 1700, 300), [(1425, 25)], 60, proposal)
        self.assertEqual(int(mask.sum()), 500)
        self.assertTrue(mask[25, 1465])
        self.assertFalse(mask[100, 1500])
        self.assertFalse(connected(rgb, (1400, 0, 1700, 300), [], 60, proposal).any())

    def test_edit(self):
        with TemporaryDirectory() as tmp:
            file = Path(tmp)/'mask.png'
            export(self.mask, file)
            self.assertTrue(np.array_equal(edited(file), self.mask))
            for bad in [Image.new('L',(H,W)), Image.new('RGB',(W,H)), Image.new('L',(W,H),128)]:
                bad.save(file)
                with self.assertRaises(ValueError):
                    edited(file)

    def test_typed_repair_example(self):
        from review import finding
        item = finding('motion_outside_mask', 'lighthouse',
                       'Inspect the mask and animation in the lighthouse crop.',
                       'compare_mask_with_animation', pixels=3, first_xy=(1470, 90), tick=200)
        self.assertEqual(item['kind'], 'motion_outside_mask')
        self.assertEqual(item['repair'], dict(kind='compare_mask_with_animation',
                                               target='lighthouse', at_xy=[1470, 90], at_tick=200))
        self.assertEqual(item['pixels'], 3)

    @unittest.skipUnless(args.player, 'requires --player')
    def test_native(self):
        video = np.stack(list(frames(args.player)))
        observed, cycle_findings, cycle_samples = cycle_audit(self.rgb, args.player, self.mask)
        self.assertEqual(cycle_samples.shape, video.shape)
        self.assertFalse(cycle_findings)
        self.assertEqual(int(observed.sum()), int(self.mask.sum()))
        def findings(data, mask=self.mask):
            return ' '.join(x['action'] for x in audit(self.rgb,data,mask)[1])
        self.assertEqual(findings(video), '')
        _, bad_mask_findings = audit(self.rgb, video, np.roll(self.mask,1,axis=1))
        self.assertIn('motion_outside_mask', [x['kind'] for x in bad_mask_findings])
        self.assertTrue(all(isinstance(x['repair'].get('kind'), str) for x in bad_mask_findings))
        self.assertIn('direction', findings(video[[0,7,6,5,4,3,2,1,8,9]]))
        video[2,90,1470] ^= 255
        video[:,528:,500:692] = video[0,528:,500:692]
        broken = findings(video)
        self.assertIn('frozen surf',broken)
        self.assertIn('mullion',broken)
        _, shifted, _ = cycle_audit(self.rgb, args.player, self.mask, inject_fault=True)
        self.assertTrue(any(f.get('kind') == 'motion_outside_mask' and
                            f.get('target') == 'lighthouse' and f.get('tick') == 200
                            for f in shifted), shifted)
        self.assertTrue(any(f.get('kind') == 'pinned_material_changed' and
                            f.get('target') == 'central_mullion' for f in shifted), shifted)

    @unittest.skipUnless(args.report, 'requires --report')
    def test_model_controls(self):
        report = json.loads(args.report.read_text())
        self.assertFalse(report['findings'])
        def calibration():
            self.assertAlmostEqual(report['cotracker']['control_4px_right_estimate'],4,delta=1)
            flow = report['raft']['regions']
            self.assertAlmostEqual(flow['right_4px']['median_dx'],4,delta=1)
            self.assertLess(flow['identical']['p95_px'],1)
            crossing = flow['crossing']
            self.assertTrue(crossing['separate_directions_recovered'])
            self.assertGreater(crossing['left_moves_right']['median_dx'],2)
            self.assertLess(crossing['right_moves_left']['median_dx'],-2)
            self.assertLess(crossing['left_moves_right']['p95_endpoint_error_px'],1)
            self.assertLess(crossing['right_moves_left']['p95_endpoint_error_px'],1)
            scores = report['lpips']['ranking']
            self.assertEqual(len([s for s in scores if s['tick']==0 and abs(s['lpips'])<1e-6]),3)
            self.assertGreater(scores[0]['lpips'],0)
            self.assertEqual(report['iou_to_sampled_glass']['snapped'],1)
            self.assertEqual(report['iou_to_full_cycle_glass']['snapped'],1)
        calibration()
        report['raft']['regions']['right_4px']['median_dx'] = -4
        with self.assertRaises(AssertionError):
            calibration()
        report['raft']['regions']['right_4px']['median_dx'] = 4
        report['raft']['regions']['crossing']['right_moves_left']['median_dx'] = 4
        report['raft']['regions']['crossing']['separate_directions_recovered'] = False
        with self.assertRaises(AssertionError):
            calibration()


if __name__ == '__main__':
    unittest.main(argv=['test_review.py'])
